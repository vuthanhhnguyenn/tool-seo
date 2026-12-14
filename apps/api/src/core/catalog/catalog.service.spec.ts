import type { Db, MongoClient } from 'mongodb';
import { loadEnv, type Env } from '../config/env';
import { CORE, type ProductDoc, type ProductGroupDoc } from '../db/collections';
import { testMongo } from '../db/testing';
import { CatalogService } from './catalog.service';

const env: Env = loadEnv({
  API_KEY: 'k'.repeat(32),
  MONGODB_URI: 'mongodb://test',
  SITE_URL: 'https://x.test',
});

/** WordPress replies per path, in the raw shape the wp-json endpoints return. */
const routes: Record<string, unknown[]> = {
  '/wp-json/wc/store/v1/products/categories': [
    { id: 36, parent: 0, name: 'Hộp carton', count: 1 },
    { id: 314, parent: 0, name: 'Hộp sóng', count: 1 },
  ],
  '/wp-json/wc/store/v1/products': [
    {
      id: 1,
      name: 'Hộp A',
      permalink: 'https://x.test/hop-a',
      categories: [{ id: 36 }],
      attributes: [{ name: 'Khổ', terms: [{ name: '40x30x20' }] }],
      description: 'Giấy kraft',
    },
    {
      id: 2,
      name: 'Hộp B',
      permalink: 'https://x.test/hop-b',
      categories: [{ id: 314 }],
      attributes: [],
      description: '',
    },
  ],
  '/wp-json/wp/v2/posts': [
    {
      id: 10,
      link: 'https://x.test/bai-viet',
      title: { rendered: 'Bài viết' },
    },
  ],
  '/wp-json/wp/v2/pages': [],
};

function wpFetch(): typeof fetch {
  return async (input: string | URL | Request) => {
    const body = routes[new URL(String(input)).pathname];
    if (!body) return new Response('not found', { status: 404 });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'x-wp-totalpages': '1' },
    });
  };
}

function makeService(db: Db, client: MongoClient): CatalogService {
  const svc = new CatalogService(db, client, env);
  svc.fetchImpl = wpFetch();
  return svc;
}

const progress = async () => {};

describe('CatalogService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });
  afterEach(async () => {
    await mongo.close();
  });

  it('sync replaces products and groups in one transaction', async () => {
    // Stale rows from an earlier sync must disappear in that same sync.
    await mongo.db.collection<ProductDoc>(CORE.products).insertOne({
      _id: 99,
      name: 'Hộp cũ',
      url: 'https://x.test/cu',
      groupIds: [36],
      attributes: [],
      description: '',
      syncedAt: '2000-01-01T00:00:00.000Z',
    });
    await mongo.db.collection<ProductGroupDoc>(CORE.productGroups).insertOne({
      _id: 98,
      parentId: 0,
      name: 'Nhóm cũ',
      count: 0,
    });

    const svc = makeService(mongo.db, mongo.client);
    await svc.onModuleInit();
    const result = await svc.sync(progress);

    expect(result).toEqual({ products: 2, groups: 2, posts: 1 });
    expect(svc.groups()).toEqual([
      { id: 36, parentId: 0, name: 'Hộp carton', count: 1 },
      { id: 314, parentId: 0, name: 'Hộp sóng', count: 1 },
    ]);
    expect(svc.products().map((p) => p.id)).toEqual([1, 2]);
    expect(svc.products(36).map((p) => p.id)).toEqual([1]);
    expect(svc.posts('bai')).toEqual([
      { title: 'Bài viết', url: 'https://x.test/bai-viet' },
    ]);
    expect(svc.linkTargets(['bài viết'])).toEqual([
      {
        id: 'post:10',
        title: 'Bài viết',
        url: 'https://x.test/bai-viet',
        kind: 'post',
      },
    ]);
  });

  it('summary counts groups, products, posts and pages, and is empty before a sync', async () => {
    const svc = makeService(mongo.db, mongo.client);
    await svc.onModuleInit();
    expect(svc.summary()).toEqual({
      groups: 0,
      products: 0,
      posts: 0,
      pages: 0,
      syncedAt: null,
    });
    await svc.sync(progress);
    const after = svc.summary();
    expect(after).toMatchObject({ groups: 2, products: 2 });
    expect(after.posts + after.pages).toBe(1);
    expect(typeof after.syncedAt).toBe('string');
  });

  it('snapshot survives restart', async () => {
    const first = makeService(mongo.db, mongo.client);
    await first.sync(progress);

    const second = new CatalogService(mongo.db, mongo.client, env);
    await second.onModuleInit();

    expect(second.groups()).toEqual(first.groups());
    expect(second.products()).toEqual(first.products());
    expect(second.posts('bai')).toEqual(first.posts('bai'));
  });

  it('saveCompany persists', async () => {
    const info = {
      brand: 'Hupuna',
      contact: '0987654321',
      deliveryAreas: ['Hà Nội'],
      competitors: ['Đối thủ A'],
    };
    const svc = makeService(mongo.db, mongo.client);
    await svc.onModuleInit();
    await svc.saveCompany(info);
    expect(svc.company()).toEqual(info);

    const fresh = new CatalogService(mongo.db, mongo.client, env);
    await fresh.onModuleInit();
    expect(fresh.company()).toEqual(info);
  });
});

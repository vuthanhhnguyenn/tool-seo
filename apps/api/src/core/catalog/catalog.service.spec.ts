import type { Db, MongoClient } from 'mongodb';
import { loadEnv, type Env } from '../config/env';
import {
  CORE,
  type ProductDoc,
  type ProductGroupDoc,
  type SettingDoc,
} from '../db/collections';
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
      content: { rendered: '<h2>Bài viết mẫu</h2><h2>Công dụng</h2><h2>Cách chọn</h2>' },
    },
  ],
  '/wp-json/wp/v2/pages': [],
};

/** The company product plugin (sp-api), behind its API key. */
const apiProducts = {
  total: 2,
  items: [
    {
      id: 5,
      name: 'Hộp API',
      permalink: 'https://x.test/hop-api',
      status: 'publish',
      price: '12000',
      short_description: '<p>Sóng B</p>',
      categories: [{ id: 36, name: 'Hộp carton', slug: 'hop-carton' }],
      attributes: [{ name: 'Khổ', values: ['60x40x40'] }],
      description: 'Sóng B',
      seo: { robots: ['index'], focus_keyword: 'hộp api' },
    },
    {
      id: 6,
      name: 'Hộp ẩn',
      permalink: 'https://x.test/hop-an',
      status: 'publish',
      categories: [{ id: 36 }],
      description: '',
      seo: { robots: ['noindex'] },
    },
  ],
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
    const outlines = [{
      title: 'Bài viết',
      url: 'https://x.test/bai-viet',
      headings: [
        { level: 2, text: 'Bài viết mẫu' },
        { level: 2, text: 'Công dụng' },
        { level: 2, text: 'Cách chọn' },
      ],
    }];
    expect(first.outlines('bài viết')).toEqual(outlines);
    expect(second.outlines('bài viết')).toEqual(outlines);
  });

  it('with a product API key, syncs from the plugin and drops the sitemap filter', async () => {
    // A sitemap saved by an earlier sync must stop filtering link targets.
    await mongo.db.collection<SettingDoc>(CORE.settings).insertOne({
      _id: 'catalog-sitemap-targets',
      value: { urls: ['https://x.test/khac'], syncedAt: '2026-01-01' },
    });
    const keyed = loadEnv({
      API_KEY: 'k'.repeat(32),
      MONGODB_URI: 'mongodb://test',
      SITE_URL: 'https://x.test',
      SITE_PRODUCT_API_KEY: 'sp_secret',
    });
    const paths: string[] = [];
    const svc = new CatalogService(mongo.db, mongo.client, keyed);
    svc.fetchImpl = async (input, init) => {
      const url = new URL(String(input));
      paths.push(url.pathname);
      // Read only: nothing may ever be written to the site.
      expect(init?.method ?? 'GET').toBe('GET');
      if (url.pathname === '/wp-json/sp-api/v1/products') {
        expect(url.searchParams.get('full')).toBe('1');
        // Never drafts or private products, even if the plugin default changes.
        expect(url.searchParams.get('status')).toBe('publish');
        expect(init?.headers).toEqual({ 'X-API-Key': 'sp_secret' });
        return new Response(JSON.stringify(apiProducts), {
          headers: { 'x-wp-totalpages': '1' },
        });
      }
      return wpFetch()(input, init);
    };
    await svc.onModuleInit();
    await svc.sync(progress);

    expect(paths).not.toContain('/wp-json/wc/store/v1/products');
    expect(paths.some((p) => p.includes('sitemap') || p === '/robots.txt')).toBe(false);
    expect(svc.products().map((p) => p.id)).toEqual([5, 6]);
    expect(svc.products()[0].attributes).toEqual([
      { name: 'Khổ', values: ['60x40x40'] },
    ]);
    expect(svc.products()[0]).toMatchObject({
      price: '12000',
      shortDescription: 'Sóng B',
      focusKeyword: 'hộp api',
    });
    const restarted = new CatalogService(mongo.db, mongo.client, keyed);
    await restarted.onModuleInit();
    expect(restarted.products()[0]).toMatchObject({
      price: '12000',
      shortDescription: 'Sóng B',
      focusKeyword: 'hộp api',
    });
    expect(svc.linkTargets(['hộp']).map((t) => t.url)).toEqual([
      'https://x.test/hop-api',
    ]);
    expect(
      await mongo.db
        .collection<SettingDoc>(CORE.settings)
        .findOne({ _id: 'catalog-sitemap-targets' }),
    ).toBeNull();
  });

  it('saveCompany persists', async () => {
    const info = {
      brand: 'Hupuna',
      contact: '0987654321',
      deliveryAreas: ['Hà Nội'],
      facts: 'Thùng 20x15x10: 3.000đ',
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

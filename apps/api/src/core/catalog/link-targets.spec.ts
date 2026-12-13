import { loadEnv } from '../config/env';
import { CORE, type SettingDoc, type SitePostDoc } from '../db/collections';
import { testMongo } from '../db/testing';
import { CatalogService } from './catalog.service';
import {
  configuredTargets,
  fetchSitemapTargets,
  normalizeTargets,
} from './sitemap-targets';

const env = loadEnv({
  API_KEY: 'k'.repeat(32),
  MONGODB_URI: 'mongodb://test',
  SITE_URL: 'https://hupuna.com',
});

describe('link target sources', () => {
  it('drops off-host and malformed targets', () => {
    expect(
      normalizeTargets(
        [
          'https://hupuna.com/guide/',
          'https://other.example/x',
          'https://hupuna.com.evil.example/x',
          'https://hupuna.com@evil.example/x',
          'https://hupuna.com:8443/x',
          'javascript:alert(1)',
        ],
        ['hupuna.com'],
      ),
    ).toEqual(['https://hupuna.com/guide']);
  });

  it('deduplicates canonical URL variants', () => {
    expect(
      normalizeTargets(
        [
          'https://www.hupuna.com/guide/?utm_source=mail#top',
          'https://hupuna.com/guide',
        ],
        ['hupuna.com', 'www.hupuna.com'],
      ),
    ).toEqual(['https://hupuna.com/guide']);
  });

  it('accepts only configured same-host URLs', () => {
    expect(
      configuredTargets('https://hupuna.com/a/\nhttps://evil.example/x', [
        'hupuna.com',
      ]),
    ).toEqual(['https://hupuna.com/a']);
    expect(
      configuredTargets('https://evil.example/x', ['hupuna.com']),
    ).toBeNull();
  });

  it('does not follow a sitemap redirect to another host', async () => {
    const requested: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requested.push(url.toString());
      if (url.pathname === '/robots.txt') {
        return new Response('Sitemap: https://hupuna.com/sitemap.xml', {
          status: 200,
        });
      }
      return new Response(null, {
        status: 302,
        headers: { location: 'https://evil.example/sitemap.xml' },
      });
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toBeNull();
    expect(requested).toEqual([
      'https://hupuna.com/robots.txt',
      'https://hupuna.com/sitemap.xml',
    ]);
  });

  it('does not follow a sitemap redirect to a non-default port', async () => {
    const requested: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requested.push(url.toString());
      if (url.pathname === '/robots.txt')
        return new Response('Sitemap: https://hupuna.com/sitemap.xml');
      return new Response(null, {
        status: 302,
        headers: { location: 'https://hupuna.com:8443/sitemap.xml' },
      });
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toBeNull();
    expect(requested).toEqual([
      'https://hupuna.com/robots.txt',
      'https://hupuna.com/sitemap.xml',
    ]);
  });

  it('reads only same-host pages from a sitemap index', async () => {
    const requested: string[] = [];
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requested.push(url.toString());
      if (url.pathname === '/robots.txt')
        return new Response('Sitemap: https://hupuna.com/sitemap_index.xml');
      if (url.pathname === '/sitemap_index.xml')
        return new Response(
          '<sitemapindex><sitemap><loc>https://hupuna.com/posts.xml</loc></sitemap><sitemap><loc>https://evil.example/x.xml</loc></sitemap><sitemap><loc>https://hupuna.com:8443/private.xml</loc></sitemap></sitemapindex>',
        );
      return new Response(
        '<urlset><url><loc>https://hupuna.com/guide/?utm_source=site</loc></url><url><loc>https://evil.example/guide</loc></url></urlset>',
      );
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toEqual(['https://hupuna.com/guide']);
    expect(requested).toEqual([
      'https://hupuna.com/robots.txt',
      'https://hupuna.com/sitemap_index.xml',
      'https://hupuna.com/posts.xml',
    ]);
  });

  it('treats out-of-range numeric XML entities as an unreadable sitemap', async () => {
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/robots.txt')
        return new Response('Sitemap: https://hupuna.com/sitemap.xml');
      return new Response(
        '<urlset><url><loc>https://hupuna.com/guide&#x110000;</loc></url></urlset>',
      );
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toBeNull();
  });

  it('stops before reading more than the sitemap byte limit', async () => {
    let emitted = 0;
    let canceled = false;
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      if (url.pathname === '/robots.txt')
        return new Response('Sitemap: https://hupuna.com/sitemap.xml');
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            emitted++;
            controller.enqueue(new Uint8Array(1024 * 1024));
          },
          cancel() {
            canceled = true;
          },
        },
        { highWaterMark: 0 },
      );
      return new Response(body);
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toBeNull();
    expect(emitted).toBeLessThanOrEqual(6);
    expect(canceled).toBe(true);
  });

  it('does not crawl an oversized sitemap index', async () => {
    const requested: string[] = [];
    const children = Array.from(
      { length: 13 },
      (_, i) => `<sitemap><loc>https://hupuna.com/${i}.xml</loc></sitemap>`,
    ).join('');
    const fetchImpl: typeof fetch = async (input) => {
      const url = new URL(String(input));
      requested.push(url.toString());
      if (url.pathname === '/robots.txt')
        return new Response('Sitemap: https://hupuna.com/sitemap_index.xml');
      return new Response(`<sitemapindex>${children}</sitemapindex>`);
    };

    await expect(
      fetchSitemapTargets('https://hupuna.com', fetchImpl),
    ).resolves.toBeNull();
    expect(requested).toEqual([
      'https://hupuna.com/robots.txt',
      'https://hupuna.com/sitemap_index.xml',
    ]);
  });

  describe('CatalogService', () => {
    let mongo: Awaited<ReturnType<typeof testMongo>>;

    beforeEach(async () => {
      mongo = await testMongo();
    });
    afterEach(async () => {
      await mongo.close();
    });

    it('retains the last good sitemap on 403 and returns only verified same-host catalog targets', async () => {
      const syncedAt = '2026-12-01T00:00:00.000Z';
      await mongo.db.collection<SettingDoc>(CORE.settings).insertOne({
        _id: 'catalog-sitemap-targets',
        value: { urls: ['https://hupuna.com/guide/'], syncedAt },
      });
      const posts = [
        {
          id: 10,
          type: 'post' as const,
          title: 'Hướng dẫn hộp carton',
          url: 'https://hupuna.com/guide/',
          summary: 'Chọn kích thước hộp carton phù hợp.',
        },
        {
          id: 11,
          type: 'post' as const,
          title: 'Hộp carton không rõ nguồn',
          url: 'https://evil.example/hop-carton/',
          summary: 'Không được đưa ra làm đích.',
        },
      ];
      const routes: Record<string, unknown[]> = {
        '/wp-json/wc/store/v1/products/categories': [],
        '/wp-json/wc/store/v1/products': [],
        '/wp-json/wp/v2/posts': posts.map((post) => ({
          id: post.id,
          link: post.url,
          title: { rendered: post.title },
          excerpt: { rendered: post.summary },
        })),
        '/wp-json/wp/v2/pages': [],
      };
      const fetchImpl: typeof fetch = async (input) => {
        const url = new URL(String(input));
        if (url.pathname === '/robots.txt')
          return new Response('Forbidden', { status: 403 });
        if (
          url.pathname.endsWith('sitemap_index.xml') ||
          url.pathname.endsWith('sitemap.xml') ||
          url.pathname.endsWith('wp-sitemap.xml')
        )
          return new Response('Forbidden', { status: 403 });
        const body = routes[url.pathname];
        if (!body) return new Response('Not found', { status: 404 });
        return new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'x-wp-totalpages': '1' },
        });
      };

      const service = new CatalogService(mongo.db, mongo.client, env);
      service.fetchImpl = fetchImpl;
      await service.onModuleInit();
      await service.sync(async () => {});

      expect(service.linkTargets(['hộp carton'])).toEqual([
        {
          id: 'post:10',
          title: 'Hướng dẫn hộp carton',
          url: 'https://hupuna.com/guide',
          kind: 'post',
          summary: 'Chọn kích thước hộp carton phù hợp.',
        },
      ]);
      expect(
        await mongo.db
          .collection<SettingDoc>(CORE.settings)
          .findOne({ _id: 'catalog-sitemap-targets' }),
      ).toMatchObject({
        value: { urls: ['https://hupuna.com/guide/'], syncedAt },
      });
    });

    it('falls back to the offline catalog when stored sitemap URLs are off-host', async () => {
      await mongo.db.collection<SettingDoc>(CORE.settings).insertOne({
        _id: 'catalog-sitemap-targets',
        value: {
          urls: ['https://evil.example/quy-cach/'],
          syncedAt: '2026-12-12T00:00:00.000Z',
        },
      });
      await mongo.db.collection<SitePostDoc>(CORE.sitePosts).insertOne({
        _id: 17,
        type: 'page',
        title: 'Quy cách hộp carton',
        url: 'https://hupuna.com/quy-cach/',
        summary: 'Thông tin quy cách được đồng bộ từ WordPress.',
        syncedAt: '2026-12-12T00:00:00.000Z',
      });
      const service = new CatalogService(mongo.db, mongo.client, env);
      await service.onModuleInit();

      expect(service.linkTargets(['hộp carton'])).toEqual([
        {
          id: 'post:17',
          title: 'Quy cách hộp carton',
          url: 'https://hupuna.com/quy-cach',
          kind: 'page',
          summary: 'Thông tin quy cách được đồng bộ từ WordPress.',
        },
      ]);
    });
  });
});

import { SearchError } from '../../core/search/geekflare.client';
import { SerpService } from '../../core/search/serp.service';
import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';
import { SerpDiscoveryService } from './serp-discovery.service';

describe('SerpDiscoveryService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  const createRun = (repo: CompetitorRepo) =>
    repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'queued',
      selectedUrls: [],
      startedBy: 'dev',
    });

  it('normalizes organic SERP pages and marks cache hits', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo);
    const serp = {
      get: jest.fn().mockResolvedValue({
        cached: true,
        fetchedAt: '2026-12-04T00:00:00.000Z',
        results: [
          {
            url: 'https://www.example.com/mang-pe/?a=1',
            title: ' Màng PE ',
            snippet: ' Thông tin ',
            position: 1,
          },
        ],
      }),
    } as unknown as SerpService;

    const discovery = await new SerpDiscoveryService(repo, serp).discover(
      run.id,
    );

    expect(discovery.cached).toBe(true);
    expect(discovery.results[0]).toMatchObject({
      domain: 'example.com',
      normalizedUrl: 'example.com/mang-pe',
      title: 'Màng PE',
      snippet: 'Thông tin',
      position: 1,
    });
    expect((await repo.run(run.id))?.status).toBe('awaiting_selection');
  });

  it('does not leave a run searching and reports empty SERP', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo);
    const serp = {
      get: jest.fn().mockResolvedValue({
        cached: false,
        fetchedAt: '2026-12-04T00:00:00.000Z',
        results: [],
      }),
    } as unknown as SerpService;

    await new SerpDiscoveryService(repo, serp).discover(run.id);
    expect(await repo.run(run.id)).toMatchObject({
      status: 'partial',
      notes: ['SERP không trả kết quả organic'],
    });
  });

  it.each([
    ['NO_CREDIT', 'Đã hết điểm Geekflare'],
    ['NO_KEY', 'Chưa cấu hình GEEKFLARE_API_KEY'],
  ] as const)('marks %s provider errors as failed', async (code, message) => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo);
    const serp = {
      get: jest.fn().mockRejectedValue(new SearchError(code, message)),
    } as unknown as SerpService;

    await expect(
      new SerpDiscoveryService(repo, serp).discover(run.id),
    ).rejects.toBeInstanceOf(SearchError);
    expect(await repo.run(run.id)).toMatchObject({
      status: 'failed',
      error: message,
    });
  });

  it('filters non-page URLs and keeps API cache metadata', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo);
    const serp = {
      get: jest.fn().mockResolvedValue({
        cached: false,
        fetchedAt: '2026-12-04T00:00:00.000Z',
        results: [
          {
            url: '/goto?url=example',
            title: 'redirect',
            snippet: '',
            position: 1,
          },
          {
            url: 'https://competitor.example/blog',
            title: 'Bài viết',
            snippet: 'Nội dung',
            position: 2,
          },
        ],
      }),
    } as unknown as SerpService;

    const result = await new SerpDiscoveryService(repo, serp).discover(run.id);
    expect(result.cached).toBe(false);
    expect(result.results).toHaveLength(1);
  });

  it('supplements SERP with a commercial query when primary results only contain marketplaces', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: 0,
      clusterName: 'Túi chống sốc',
      intent: null,
      focusKeyword: 'Túi chống sốc',
      secondaryKeywords: [],
      status: 'queued',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const serp = {
      get: jest.fn().mockImplementation(async (query: string) => {
        if (query === 'Túi chống sốc') {
          return {
            cached: false,
            fetchedAt: '2026-12-10T00:00:00.000Z',
            results: [
              {
                url: 'https://shopee.vn/tui-chong-soc-laptop',
                title: 'Shopee',
                snippet: '',
                position: 1,
              },
              {
                url: 'https://www.dienmayxanh.com/tui-chong-soc',
                title: 'Điện Máy Xanh',
                snippet: '',
                position: 2,
              },
            ],
          };
        }
        return {
          cached: false,
          fetchedAt: '2026-12-10T00:00:00.000Z',
          results: [
            {
              url: 'https://shopee.vn/ignored-extra',
              title: 'Shopee Extra',
              snippet: '',
              position: 1,
            },
            {
              url: 'https://vietbox.vn/tui-xop-hoi-chong-soc',
              title: 'Túi xốp hơi chống sốc giá sỉ',
              snippet: 'Xưởng sản xuất túi chống sốc',
              position: 2,
            },
            {
              url: 'https://baobigiare.vn/tui-chong-soc-dong-hang',
              title: 'Túi chống sốc đóng hàng',
              snippet: 'Báo giá sỉ',
              position: 3,
            },
          ],
        };
      }),
    } as unknown as SerpService;

    const discovery = await new SerpDiscoveryService(repo, serp).discover(
      run.id,
    );

    expect(serp.get).toHaveBeenCalledWith('Túi chống sốc giá sỉ', {
      minResults: 5,
    });
    expect(discovery.results.map((r) => r.domain)).toEqual([
      'shopee.vn',
      'dienmayxanh.com',
      'vietbox.vn',
      'baobigiare.vn',
    ]);
  });
});

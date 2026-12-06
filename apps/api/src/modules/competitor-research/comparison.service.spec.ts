import {
  normalizeTopic,
  extractTopicsFromHeadings,
  ComparisonService,
} from './comparison.service';
import { CompetitorRepo } from './competitor.repo';
import { testMongo } from '../../core/db/testing';
import {
  CORE,
  type ProductDoc,
  type SitePostDoc,
} from '../../core/db/collections';

describe('Competitor topic extraction', () => {
  it('normalizes Vietnamese accents and punctuation', () => {
    expect(normalizeTopic('Cách chọn màng PE')).toBe('cach chon mang pe');
  });

  it('extracts unique rule-based topics', () => {
    expect(
      extractTopicsFromHeadings([
        'Cách chọn màng PE',
        'Định nghĩa màng PE',
        'Cách chọn màng PE',
      ]),
    ).toEqual(['cach chon mang pe', 'dinh nghia mang pe']);
  });
});

describe('ComparisonService', () => {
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
      status: 'done',
      selectedUrls: [],
      startedBy: 'dev',
    });

  it('counts topics per crawled page and exposes source URLs', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const run = await createRun(repo);
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://one.example/page',
        domain: 'one.example',
        title: 'Màng PE',
        snippet: '',
        position: 1,
      },
      {
        url: 'https://two.example/page',
        domain: 'two.example',
        title: 'Màng PE',
        snippet: '',
        position: 2,
      },
    ]);
    await repo.saveCrawl(run.id, 'https://one.example/page', {
      title: 'Màng PE',
      metaDescription: null,
      h1: 'Cách chọn màng PE',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 100,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [
        { tag: 'h1', text: 'Cách chọn màng PE', position: 0 },
        { tag: 'h2', text: 'Định nghĩa', position: 1 },
      ],
    });
    await repo.saveCrawl(run.id, 'https://two.example/page', {
      title: 'Màng PE',
      metaDescription: null,
      h1: 'Cách chọn màng PE',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 90,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [
        { tag: 'h1', text: 'Cách chọn màng PE', position: 0 },
        { tag: 'h2', text: 'Quy cách', position: 1 },
      ],
    });

    const result = await new ComparisonService(repo, db).compare(run.id);
    expect(result.method).toBe('rule-based');
    expect(result.noSeoMetricsClaimed).toBe(true);
    expect(
      result.topics.find(
        (topic) => topic.normalizedTopic === 'cach chon mang pe',
      ),
    ).toMatchObject({
      pageCount: 2,
      sourceUrls: ['https://one.example/page', 'https://two.example/page'],
    });
  });

  it('uses company posts/products and never infers gaps without company data', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const run = await createRun(repo);
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://competitor.example/page',
        domain: 'competitor.example',
        title: 'Màng PE',
        snippet: '',
        position: 1,
      },
    ]);
    await repo.saveCrawl(run.id, 'https://competitor.example/page', {
      title: 'Màng PE',
      metaDescription: null,
      h1: 'Cách chọn màng PE',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 100,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [
        { tag: 'h1', text: 'Cách chọn màng PE', position: 0 },
        { tag: 'h2', text: 'Quy cách cuộn', position: 1 },
      ],
    });

    const service = new ComparisonService(repo, db);
    expect((await service.compare(run.id)).companyCoverageStatus).toBe(
      'unavailable',
    );

    await mongo.db.collection<SitePostDoc>(CORE.sitePosts).insertOne({
      _id: 1,
      type: 'post',
      title: 'Cách chọn màng PE',
      url: 'https://hupuna.com/cach-chon-mang-pe',
      syncedAt: '2026-12-04T00:00:00.000Z',
    });
    await mongo.db.collection<ProductDoc>(CORE.products).insertOne({
      _id: 1,
      name: 'Màng PE quấn tay',
      url: 'https://hupuna.com/product/mang-pe',
      groupIds: [36],
      attributes: [],
      description: 'Quy cách cuộn',
      syncedAt: '2026-12-04T00:00:00.000Z',
    });

    const result = await service.compare(run.id);
    expect(result.companyCoverageStatus).toBe('available');
    expect(result.companyCoverage.some((item) => item.covered)).toBe(true);
  });
});

import { CompetitorInsightSchema } from '@seo/shared';
import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';
import { InsightService } from './insight.service';

const validInsight = {
  summary: 'Các trang đối thủ phổ biến trình bày quy cách và cách chọn.',
  mandatoryTopics: ['Quy cách', 'Cách chọn'],
  missingTopics: ['Kinh nghiệm thực tế'],
  weakPoints: ['Thiếu ví dụ'],
  opportunities: ['Thêm hướng dẫn chọn theo khổ cuộn'],
  suggestedStructure: ['H2 Quy cách', 'H2 Cách chọn', 'H3 Ví dụ'],
  priorities: [
    {
      topic: 'Cách chọn',
      priority: 'high',
      reason: 'Topic xuất hiện trong nhiều heading.',
      evidenceUrls: ['https://competitor.example/page'],
    },
  ],
  evidenceUrls: ['https://competitor.example/page'],
};

describe('CompetitorInsightSchema', () => {
  it('accepts a valid insight response', () => {
    expect(CompetitorInsightSchema.safeParse(validInsight).success).toBe(true);
  });

  it('rejects missing required fields and extra metrics', () => {
    expect(
      CompetitorInsightSchema.safeParse({
        summary: 'Thiếu các trường bắt buộc',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid evidence URLs', () => {
    expect(
      CompetitorInsightSchema.safeParse({
        ...validInsight,
        evidenceUrls: ['not-a-url'],
      }).success,
    ).toBe(false);
  });
});

describe('InsightService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  const runSetup = async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const run = await repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: ['https://competitor.example/page'],
      startedBy: 'dev',
    });
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://competitor.example/page',
        domain: 'competitor.example',
        title: 'Màng PE',
        snippet: 'Thông tin',
        position: 1,
      },
    ]);
    await repo.saveCrawl(run.id, 'https://competitor.example/page', {
      title: 'Màng PE',
      metaDescription: 'Hướng dẫn',
      h1: 'Cách chọn màng PE',
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 100,
      crawlError: null,
      fetchedAt: '2026-12-04T00:00:00.000Z',
      sections: [{ tag: 'h1', text: 'Cách chọn màng PE', position: 0 }],
    });
    return { db, repo, run };
  };

  it('saves a valid AI insight with prompt version and model metadata', async () => {
    const { db, repo, run } = await runSetup();
    const ai = {
      call: jest.fn().mockResolvedValue(validInsight),
    };
    const comparison = {
      get: jest.fn().mockReturnValue({
        runId: run.id,
        method: 'rule-based',
        topics: [],
        companyCoverageStatus: 'unavailable',
        companyCoverage: [],
        contentGaps: [],
        noSeoMetricsClaimed: true,
        computedAt: '2026-12-04T00:00:00.000Z',
      }),
    };
    const service = new InsightService(
      repo,
      ai as never,
      comparison as never,
      db,
    );

    const result = await service.generate(run.id);
    expect(result.ai).toEqual({
      ...validInsight,
      summary: `Độ tin cậy thấp: chỉ đọc được 1 trang đối thủ. ${validInsight.summary}`,
    });
    expect(result.promptVersion).toMatch(/^[a-f0-9]{12}$/);
    expect(result.model).toBeTruthy();
  });

  it('rejects AI text that invents SEO metrics', async () => {
    const { db, repo, run } = await runSetup();
    const ai = {
      call: jest.fn().mockResolvedValue({
        ...validInsight,
        summary: 'Trang có organic traffic 10000 và backlink 500.',
      }),
    };
    const comparison = {
      get: jest.fn().mockReturnValue({
        runId: run.id,
        method: 'rule-based',
        topics: [],
        companyCoverageStatus: 'unavailable',
        companyCoverage: [],
        contentGaps: [],
        noSeoMetricsClaimed: true,
        computedAt: '2026-12-04T00:00:00.000Z',
      }),
    };
    const service = new InsightService(
      repo,
      ai as never,
      comparison as never,
      db,
    );

    await expect(service.generate(run.id)).rejects.toThrow('metric SEO');
  });

  it('preserves partial run status after successful AI retry', async () => {
    const { db, repo, run } = await runSetup();
    await repo.setStatus(run.id, 'partial');
    const ai = {
      call: jest.fn().mockResolvedValue(validInsight),
    };
    const comparison = {
      get: jest.fn().mockReturnValue({
        runId: run.id,
        method: 'rule-based',
        topics: [],
        companyCoverageStatus: 'unavailable',
        companyCoverage: [],
        contentGaps: [],
        noSeoMetricsClaimed: true,
        computedAt: '2026-12-04T00:00:00.000Z',
      }),
    };
    const service = new InsightService(
      repo,
      ai as never,
      comparison as never,
      db,
    );

    await service.generate(run.id);
    expect((await repo.run(run.id))?.status).toBe('partial');
  });
});

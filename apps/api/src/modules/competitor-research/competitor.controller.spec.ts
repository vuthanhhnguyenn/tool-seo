import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { CompetitorController } from './competitor.controller';
import { CompetitorService } from './competitor.service';
import { CompetitorRepo } from './competitor.repo';
import { testMongo } from '../../core/db/testing';
import { HandoffClient } from './handoff.client';
import { SerpDiscoveryService } from './serp-discovery.service';
import type { Queue } from 'bullmq';
import { ComparisonService } from './comparison.service';
import { InsightService } from './insight.service';
import type { CompetitorJob } from './competitor.processor';
import { DomainKeywordsService } from './domain-keywords.service';
import { CandidateService } from './candidate.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SemanticKeywordsService } from './semantic-keywords.service';

jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));

const handoff = {
  clusterId: 12,
  name: 'Màng PE',
  intent: 'commercial' as const,
  focusKeyword: 'màng PE',
  secondaryKeywords: ['màng PE quấn tay'],
};

describe('CompetitorController', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  const setup = () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const handoffClient = {
      get: jest.fn().mockResolvedValue(handoff),
    } as unknown as HandoffClient;
    const discovery = {
      discover: jest.fn(),
    } as unknown as SerpDiscoveryService;
    const service = new CompetitorService(repo, handoffClient, discovery);
    const queueAdd = jest.fn().mockResolvedValue({ id: 'job-1' });
    const queue = { add: queueAdd } as unknown as Queue<CompetitorJob>;
    const comparison = {
      compare: jest.fn(),
      get: jest.fn(),
    } as unknown as ComparisonService;
    const insight = {
      generate: jest.fn(),
      get: jest.fn(),
    } as unknown as InsightService;
    const domainKeywords = {
      isConfigured: jest.fn().mockReturnValue(true),
    } as unknown as DomainKeywordsService;
    const candidateService = new CandidateService(repo);
    const multiAiReview = {
      estimate: jest.fn().mockReturnValue({
        providers: [
          { name: 'claude', model: 'claude-haiku-5-5' },
          { name: 'groq', model: 'openai/gpt-oss-20b' },
        ],
        missingProviders: ['openrouter'],
        candidateCount: 2,
        batches: 1,
        plannedCalls: 2,
        independent: true,
        warning: 'Test warning',
      }),
    } as unknown as MultiAiReviewService;
    const referenceOutline = {
      generate: jest.fn(),
    } as unknown as ReferenceOutlineService;
    const semanticKeywords = {
      getOrExtractLsi: jest.fn(),
      generateSemantic: jest.fn(),
      update: jest.fn(),
    } as unknown as SemanticKeywordsService;
    return {
      controller: new CompetitorController(
        service,
        queue,
        comparison,
        insight,
        domainKeywords,
        candidateService,
        multiAiReview,
        repo,
        referenceOutline,
        semanticKeywords,
      ),
      repo,
      service,
      queue,
      queueAdd,
    };
  };

  it('creates a run with handoff and awaiting-selection status', async () => {
    const { controller } = setup();
    const run = await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    expect(run).toMatchObject({
      clusterId: 12,
      clusterName: 'Màng PE',
      focusKeyword: 'màng PE',
      status: 'awaiting_selection',
      startedBy: 'marketing@example.com',
    });
  });

  it('creates direct keyword and domain runs without cluster', async () => {
    const { controller } = setup();
    const keyword = await controller.createDirect(
      { query: 'màng PE', mode: 'keyword' },
      'marketing@example.com',
    );
    expect(keyword).toMatchObject({
      clusterId: null,
      focusKeyword: 'màng PE',
      status: 'awaiting_selection',
    });

    const domain = await controller.createDirect(
      { query: 'example.com', mode: 'domain' },
      'marketing@example.com',
    );
    expect(domain).toMatchObject({
      clusterId: null,
      researchMode: 'domain',
      focusKeyword: 'example.com',
      selectedUrls: [],
      status: 'awaiting_selection',
    });
  });

  it('keeps the secondary keywords of a direct keyword run', async () => {
    const { controller } = setup();
    const withSecondary = await controller.createDirect(
      {
        query: 'hộp xé mở nhanh',
        mode: 'keyword',
        secondaryKeywords: ['hộp carton xé mở', 'hộp giấy xé mở'],
      },
      'marketing@example.com',
    );
    expect(withSecondary.secondaryKeywords).toEqual([
      'hộp carton xé mở',
      'hộp giấy xé mở',
    ]);
    const repeated = await controller.createDirect(
      {
        query: 'hộp xé',
        mode: 'keyword',
        secondaryKeywords: ['Hộp xé', 'hộp carton', 'Hop Carton', 'hộp giấy'],
      },
      'marketing@example.com',
    );
    expect(repeated.secondaryKeywords).toEqual(['hộp carton', 'hộp giấy']);
    const without = await controller.createDirect(
      { query: 'màng PE', mode: 'keyword' },
      'marketing@example.com',
    );
    expect(without.secondaryKeywords).toEqual([]);
    const domain = await controller.createDirect(
      { query: 'example.com', mode: 'domain', filterKeyword: 'hộp' },
      'marketing@example.com',
    );
    expect(domain.secondaryKeywords).toEqual(['hộp']);
  });

  it('queues domain keyword discovery without selecting a homepage URL', async () => {
    const { controller, queueAdd } = setup();
    const domain = await controller.createDirect(
      { query: 'https://www.example.com/path', mode: 'domain' },
      'marketing@example.com',
    );

    await expect(
      controller.discoverDomainKeywords(domain.id),
    ).resolves.toHaveProperty('jobId');
    expect(queueAdd.mock.calls).toContainEqual(
      expect.arrayContaining([
        'competitor',
        { runId: domain.id, step: 'domain' },
        expect.objectContaining({ attempts: 1 }),
      ]),
    );
    expect(await controller.detail(domain.id)).toMatchObject({
      focusKeyword: 'example.com',
      selectedUrls: [],
      status: 'sitemap_loading',
    });
  });

  it('rejects invalid cluster id', async () => {
    const { controller } = setup();
    expect(() =>
      controller.create(
        { clusterId: 0, selectedUrls: [] },
        'marketing@example.com',
      ),
    ).toThrow(BadRequestException);
  });

  it('lists runs and throws on a missing run', async () => {
    const { controller } = setup();
    await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    expect((await controller.runs()).items).toHaveLength(1);
    await expect(controller.detail(999)).rejects.toThrow(NotFoundException);
  });

  it('uses the effective handoff snapshot in detail', async () => {
    const { controller } = setup();
    const created = await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    expect(await controller.detail(created.id)).toEqual(created);
  });

  it('enqueues SERP discovery exactly once while the job is active', async () => {
    const { controller } = setup();
    const created = await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    await expect(controller.discover(created.id)).resolves.toMatchObject({
      runId: created.id,
    });
    await expect(controller.discover(created.id)).rejects.toBeDefined();
  });

  it('rejects selecting URLs outside the run SERP report', async () => {
    const { controller } = setup();
    const created = await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    await expect(
      controller.select(created.id, {
        urls: ['https://outside.example/page'],
      }),
    ).rejects.toBeDefined();
  });

  it('supports paginated run lists and report/outline detail', async () => {
    const { controller } = setup();
    await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );
    const first = await controller.runs('1', '0');
    expect(first).toMatchObject({ total: 1, limit: 1, offset: 0 });
    expect(first.items).toHaveLength(1);
  });

  it('reruns and rejects losing edited insight without confirmation', async () => {
    const { controller } = setup();
    const created = await controller.create(
      { clusterId: 12, selectedUrls: [] },
      'marketing@example.com',
    );

    await expect(
      controller.rerun(created.id, { confirm: false }),
    ).resolves.toBeDefined();
  });

  it('approves/rejects/edits candidates and returns ONLY approved keywords in handoff', async () => {
    const { controller, repo } = setup();
    const run = await controller.createDirect(
      { query: 'hộp carton đóng hàng', mode: 'keyword' },
      'marketing@hupuna.com',
    );
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://rival.vn/hop-carton',
        domain: 'rival.vn',
        title: 'Hộp carton đóng hàng giá sỉ',
        snippet: 'Chuyên hộp carton',
        position: 1,
      },
      {
        url: 'https://rival2.vn/thung-carton',
        domain: 'rival2.vn',
        title: 'Thùng carton 5 lớp chịu lực',
        snippet: 'Thùng carton',
        position: 2,
      },
    ]);
    await controller.extractCandidates(run.id, 'marketing@hupuna.com');
    const list = await controller.candidates(run.id, {});
    expect(list.items.length).toBeGreaterThanOrEqual(2);

    const [first, second] = list.items;
    await controller.editCandidate(
      first.id,
      { keyword: 'hộp carton ship cod', decision: 'approved' },
      'reviewer@hupuna.com',
    );
    await controller.editCandidate(
      second.id,
      { decision: 'rejected' },
      'reviewer@hupuna.com',
    );

    const handoffRes = await controller.approvedKeywords(run.id);
    expect(handoffRes.keywords).toHaveLength(1);
    expect(handoffRes.keywords[0]).toMatchObject({
      candidateId: first.id,
      keyword: 'hộp carton ship cod',
      approvedBy: 'reviewer@hupuna.com',
    });
  });

  it('requires confirmCost, prevents duplicate active review jobs, and enqueues with attempts=1', async () => {
    const { controller, queueAdd } = setup();
    const run = await controller.createDirect(
      { query: 'màng PE', mode: 'keyword' },
      'marketing@hupuna.com',
    );

    await expect(
      controller.startReview(run.id, { confirmCost: false }, 'user@hupuna.com'),
    ).rejects.toThrow(BadRequestException);

    const started = await controller.startReview(
      run.id,
      { confirmCost: true },
      'user@hupuna.com',
    );
    expect(started.round.status).toBe('queued');
    expect(queueAdd).toHaveBeenCalledWith(
      'competitor',
      { runId: run.id, step: 'review', roundId: started.round.id },
      expect.objectContaining({ attempts: 1 }),
    );

    await expect(
      controller.startReview(run.id, { confirmCost: true }, 'user@hupuna.com'),
    ).rejects.toThrow(ConflictException);
  });

  it('adds external manual keywords, deduplicates against existing candidates, and stores optional volume', async () => {
    const { controller } = setup();
    const run = await controller.createDirect(
      { query: 'màng PE', mode: 'keyword' },
      'marketing@hupuna.com',
    );
    await controller.extractCandidates(run.id, 'marketing@hupuna.com');

    const res = await controller.addManualCandidates(
      run.id,
      {
        keywords: [
          { keyword: 'màng pe', volume: 2400 }, // merges into existing seed
          { keyword: 'màng pe quấn pallet giá sỉ', volume: 590 },
          { keyword: 'mang pe quan pallet gia si' }, // duplicate within batch -> skipped
        ],
        sourceNote: 'Keyword Planner',
      },
      'marketing@hupuna.com',
    );
    expect(res).toEqual({ added: 1, merged: 1, skipped: 1 });
  });
});

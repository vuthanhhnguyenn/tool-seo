import { MAX_COMPETITOR_URLS_PER_RUN } from '@seo/shared';
import type { Queue } from 'bullmq';
import { testMongo } from '../../core/db/testing';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import {
  CompetitorProcessor,
  type CompetitorJob,
} from './competitor.processor';
import { CompetitorRepo } from './competitor.repo';
import { MultiAiReviewService } from './multi-ai-review.service';
import { PageClassifierService } from './page-classifier.service';
import { PageFetcherService } from './page-fetcher.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SerpDiscoveryService } from './serp-discovery.service';

jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
  Processor: () => (target: unknown) => target,
  OnWorkerEvent: () => () => undefined,
  WorkerHost: class {},
}));

const fakeJob = (data: CompetitorJob) =>
  ({
    id: 'parent-job',
    data,
    updateProgress: jest.fn().mockResolvedValue(undefined),
  }) as never;

function makeProcessor(overrides: {
  repo: CompetitorRepo;
  queue?: Queue<CompetitorJob>;
  discovery?: Partial<SerpDiscoveryService>;
  fetcher?: Partial<PageFetcherService>;
  comparison?: Partial<ComparisonService>;
  domainKeywords?: { analyzeRun: jest.Mock };
  pageClassifier?: Partial<PageClassifierService>;
  candidateService?: Partial<CandidateService>;
  multiAiReview?: Partial<MultiAiReviewService>;
  referenceOutline?: Partial<ReferenceOutlineService>;
}) {
  return new CompetitorProcessor(
    overrides.queue ?? ({ add: jest.fn() } as never),
    overrides.repo,
    (overrides.discovery ?? { discover: jest.fn() }) as never,
    (overrides.fetcher ?? {
      crawlRun: jest.fn().mockResolvedValue([]),
    }) as never,
    (overrides.comparison ?? { compare: jest.fn() }) as never,
    (overrides.domainKeywords ?? { analyzeRun: jest.fn() }) as never,
    (overrides.pageClassifier ?? {
      classifyRun: jest.fn().mockResolvedValue(0),
    }) as never,
    (overrides.candidateService ?? {
      extractForRun: jest.fn().mockReturnValue(0),
    }) as never,
    (overrides.multiAiReview ?? {
      runRound: jest.fn().mockResolvedValue({ status: 'done' }),
    }) as never,
    (overrides.referenceOutline ?? {
      generate: jest.fn().mockResolvedValue(undefined),
    }) as never,
  );
}

describe('CompetitorProcessor', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  it('runs SERP discovery and updates progress', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'serp_loading',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const discovery = {
      discover: jest.fn().mockResolvedValue({ runId: run.id }),
    };
    const queueAdd = jest.fn().mockResolvedValue(undefined);
    const processor = makeProcessor({
      repo,
      queue: { add: queueAdd } as never,
      discovery,
    });

    await expect(
      processor.process(fakeJob({ runId: run.id, step: 'serp' })),
    ).resolves.toEqual({ runId: run.id });
    expect(queueAdd).not.toHaveBeenCalled();
    expect(discovery.discover).toHaveBeenCalledWith(run.id);
  });

  it('rejects invalid selection count', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'queued',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const processor = makeProcessor({ repo });

    await expect(
      processor.process(fakeJob({ runId: run.id, step: 'selection' })),
    ).rejects.toThrow(`Cần chọn từ 1 đến ${MAX_COMPETITOR_URLS_PER_RUN} URL`);
  });

  it('crawls 20 pages, classifies each page, and extracts sourced candidates', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const urls = Array.from(
      { length: MAX_COMPETITOR_URLS_PER_RUN },
      (_, index) => `https://example.com/page-${index}`,
    );
    const run = await repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'queued',
      selectedUrls: urls,
      startedBy: 'dev',
    });
    const job = {
      data: { runId: run.id, step: 'selection' as const },
      updateProgress: jest.fn().mockResolvedValue(undefined),
    };
    const pageClassifier = { classifyRun: jest.fn().mockResolvedValue(20) };
    const candidateService = { extractForRun: jest.fn().mockReturnValue(15) };
    const comparison = { compare: jest.fn() };
    const processor = makeProcessor({
      repo,
      fetcher: {
        crawlRun: jest.fn(async (_runId, onProgress) => {
          await onProgress?.(10, 20);
          await onProgress?.(20, 20);
          await repo.setStatus(run.id, 'done');
          return [];
        }),
      },
      pageClassifier,
      candidateService,
      comparison,
    });

    await processor.process(job as never);

    expect(pageClassifier.classifyRun).toHaveBeenCalledWith(run.id);
    expect(candidateService.extractForRun).toHaveBeenCalledWith(run.id);
    expect(comparison.compare).toHaveBeenCalledWith(run.id);
    expect((await repo.run(run.id))?.status).toBe('done');
    expect(job.updateProgress).toHaveBeenLastCalledWith(100);
  });

  it('automatically queues extraction for the top 20 SERP pages', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'keyword',
      clusterName: 'màng pe',
      intent: null,
      focusKeyword: 'màng pe',
      secondaryKeywords: [],
      status: 'serp_loading',
      selectedUrls: [],
      startedBy: 'dev',
    });
    await repo.replaceSerpPages(
      run.id,
      Array.from({ length: MAX_COMPETITOR_URLS_PER_RUN + 2 }, (_, index) => ({
        url: `https://example.com/page-${index + 1}`,
        domain: 'example.com',
        title: `Page ${index + 1}`,
        snippet: null,
        position: index + 1,
      })),
    );
    const queueAdd = jest.fn().mockResolvedValue(undefined);
    const processor = makeProcessor({
      repo,
      queue: { add: queueAdd } as never,
      discovery: { discover: jest.fn().mockResolvedValue({ runId: run.id }) },
    });

    await expect(
      processor.process(fakeJob({ runId: run.id, step: 'serp' })),
    ).resolves.toEqual({ runId: run.id, nextJobId: 'parent-job-selection' });

    expect(queueAdd).toHaveBeenCalledWith(
      'competitor',
      { runId: run.id, step: 'selection' },
      expect.objectContaining({
        jobId: 'parent-job-selection',
        attempts: 3,
      }),
    );
  });

  it('runs domain keyword discovery and extracts candidates from DataForSEO results', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'domain',
      clusterName: 'example.com',
      intent: null,
      focusKeyword: 'example.com',
      secondaryKeywords: [],
      status: 'domain_loading',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const domainKeywords = {
      analyzeRun: jest.fn(async (id: number) => {
        await repo.setStatus(id, 'done');
      }),
    };
    const candidateService = { extractForRun: jest.fn().mockReturnValue(10) };
    const processor = makeProcessor({ repo, domainKeywords, candidateService });

    await expect(
      processor.process(fakeJob({ runId: run.id, step: 'domain' })),
    ).resolves.toEqual({ runId: run.id });
    expect(domainKeywords.analyzeRun).toHaveBeenCalledWith(run.id);
    expect(candidateService.extractForRun).toHaveBeenCalledWith(run.id);
  });

  it('runs multi-AI review step and marks round failed on unexpected error', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'keyword',
      clusterName: 'hộp carton',
      intent: null,
      focusKeyword: 'hộp carton',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: [],
      startedBy: 'dev',
    });
    const round = await repo.createReviewRound({
      runId: run.id,
      providers: [{ name: 'claude', model: 'lite' }],
      candidateCount: 1,
      plannedCalls: 1,
      startedBy: 'dev',
    });
    const processor = makeProcessor({
      repo,
      multiAiReview: {
        runRound: jest.fn().mockRejectedValue(new Error('Review boom')),
      },
    });

    await expect(
      processor.process(
        fakeJob({ runId: run.id, step: 'review', roundId: round.id }),
      ),
    ).rejects.toThrow('Review boom');
    expect((await repo.reviewRound(round.id))?.status).toBe('failed');
    expect((await repo.run(run.id))?.status).toBe('done'); // run itself stays intact
  });
});

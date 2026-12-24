import { createServer, type Server } from 'node:http';
import { EventEmitter } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createHash } from 'node:crypto';
import { TopicSnapshotSchema, type TopicSnapshot } from '@seo/shared';
import type { Db } from 'mongodb';
import type Redis from 'ioredis';
import type { Queue } from 'bullmq';
import { testMongo } from '../../core/db/testing';
import type { Env } from '../../core/config/env';
import { BatchesService, buildMockTopicSnapshot } from './batches.service';
import { BudgetService } from './budget.service';

const KEY = 'k'.repeat(32);
const selection = {
  topics: [{ keyword: 'hộp carton', clusterId: 12, notes: 'Dùng cho hàng dễ vỡ' }],
  voices: ['tu_van', 'chuyen_gia'],
};

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value as Record<string, unknown>).sort().map((key) =>
      `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`,
    ).join(',')}}`;
  }
  return JSON.stringify(value);
}

function snapshotWithValidDigest(snapshot: TopicSnapshot): TopicSnapshot {
  const volatile = new Set([
    'snapshotId', 'snapshot_id', 'digest', 'voice', 'outlineVersionId', 'outline_version_id',
    'articleId', 'article_id', 'versionId', 'version_id', 'createdAt', 'created_at',
    'updatedAt', 'updated_at', 'capturedAt', 'captured_at', 'fetchedAt', 'fetched_at',
    'generatedAt', 'generated_at', 'runAt', 'run_at',
  ]);
  const strip = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(strip);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !volatile.has(key)).map(([key, item]) => [key, strip(item)]));
    }
    return value;
  };
  const digest = createHash('sha256').update(canonical(strip(snapshot))).digest('hex');
  return { ...snapshot, snapshotId: `snap_${digest.slice(0, 32)}`, digest };
}

describe('writing batches', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  let writer: Server;
  let service: BatchesService;
  let serviceEnv: Env;
  let writerUrl: string;
  let groupsCreated: number;
  let variantsCreated: number;
  let snapshotsSeen: unknown[];
  let unexpectedPaths: string[];
  let queueRows: Map<string, { name: string; data: unknown }>;
  let holdVariantResponses: boolean;
  let variantGate: Promise<void>;
  let releaseVariants: () => void;
  let waitForVariantCount: (count: number) => Promise<void>;
  let liveSnapshot: TopicSnapshot | null;
  let liveReady: boolean;
  let liveStageRequests: Record<string, unknown>[];
  let liveCommitRequests: Record<string, unknown>[];
  let liveCommitNeedsReview: boolean;
  let topicPrepareRequests: Record<string, unknown>[];
  let topicPrepareMode: 'prepared' | 'needs_review' = 'prepared';
  let dropTopicPrepareResponse = false;
  let failTopicReadOnce = false;
  const topicPrepareResults = new Map<string, Record<string, unknown>>();
  const topicPrepareReads: string[] = [];

  beforeEach(async () => {
    mongo = await testMongo();
    groupsCreated = 0;
    variantsCreated = 0;
    snapshotsSeen = [];
    unexpectedPaths = [];
    queueRows = new Map();
    holdVariantResponses = false;
    variantGate = Promise.resolve();
    releaseVariants = () => undefined;
    waitForVariantCount = async (count) => {
      while (variantsCreated < count) await new Promise((resolve) => setTimeout(resolve, 1));
    };
    liveSnapshot = null;
    liveReady = false;
    liveStageRequests = [];
    liveCommitRequests = [];
    liveCommitNeedsReview = false;
    topicPrepareRequests = [];
    topicPrepareMode = 'prepared';
    dropTopicPrepareResponse = false;
    failTopicReadOnce = false;
    topicPrepareResults.clear();
    topicPrepareReads.length = 0;
    const groupIds = new Map<string, string>();
    const articleIds = new Map<string, number>();
    let nextArticleId = 40;
    writer = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString()));
      req.on('end', () => {
        if (req.method === 'GET' && req.url === '/internal/writing/jobs/health') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            mode: 'mock', ready: true, liveReady, liveProvider: 'hupuna-gateway', liveModel: 'writer-model',
          }));
          return;
        }
        if (req.method === 'POST' && req.url === '/internal/writing/batches/topics/prepare') {
          const value = JSON.parse(body) as Record<string, unknown>;
          topicPrepareRequests.push(value);
          const result = topicPrepareMode === 'prepared'
            ? { status: 'prepared', outputId: `prep_out_${topicPrepareRequests.length}`, snapshot: buildMockTopicSnapshot(String(value.keyword)), usage: { model: 'writer-model', inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, promptVersion: 'outline-v1' } }
            : { status: 'needs_review', outputId: `prep_out_${topicPrepareRequests.length}`, usage: { model: 'writer-model', inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0, promptVersion: 'outline-v1' }, reason: 'BLOCKING_RULES' };
          topicPrepareResults.set(`${value.jobId}:${value.attempt}`, result);
          if (dropTopicPrepareResponse) { res.destroy(); return; }
          res.writeHead(202, { 'content-type': 'application/json' });
          res.end(JSON.stringify(result));
          return;
        }
        const prepAttempt = req.url?.match(/^\/internal\/writing\/batches\/topics\/attempts\/([^/]+)\/(\d+)$/);
        if (req.method === 'GET' && prepAttempt) {
          const key = `${decodeURIComponent(prepAttempt[1])}:${prepAttempt[2]}`;
          topicPrepareReads.push(key);
          const result = failTopicReadOnce ? undefined : topicPrepareResults.get(key);
          failTopicReadOnce = false;
          res.writeHead(result ? 200 : 404, { 'content-type': 'application/json' });
          res.end(JSON.stringify(result ?? {}));
          return;
        }
        const snapshotPath = req.url?.match(/^\/internal\/writing\/jobs\/snapshots\/(snap_[a-f0-9]{32})$/);
        if (req.method === 'GET' && snapshotPath) {
          res.writeHead(liveSnapshot?.snapshotId === snapshotPath[1] ? 200 : 404, { 'content-type': 'application/json' });
          res.end(JSON.stringify(liveSnapshot?.snapshotId === snapshotPath[1] ? liveSnapshot : {}));
          return;
        }
        if (req.method === 'POST' && req.url === '/writing/groups') {
          const value = JSON.parse(body) as { batchId: string; snapshot?: unknown; snapshotId?: string };
          const preparedSnapshot = [...topicPrepareResults.values()]
            .map((result) => result.snapshot as TopicSnapshot | undefined)
            .find((item) => item?.snapshotId === value.snapshotId);
          const snapshot = value.snapshot ?? (value.snapshotId === liveSnapshot?.snapshotId ? liveSnapshot : preparedSnapshot);
          const parsed = TopicSnapshotSchema.safeParse(snapshot);
          if (!parsed.success) {
            res.writeHead(422);
            res.end('{}');
            return;
          }
          snapshotsSeen.push(parsed.data);
          groupsCreated += 1;
          const key = `${value.batchId}:${parsed.data.snapshotId}`;
          const id = groupIds.get(key) ?? `grp_${groupsCreated}`;
          groupIds.set(key, id);
          res.writeHead(201, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ id, snapshotId: parsed.data.snapshotId }));
          return;
        }
        if (req.method === 'POST' && req.url === '/internal/writing/jobs') {
          const value = JSON.parse(body) as Record<string, unknown>;
          liveStageRequests.push(value);
          res.writeHead(202, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            status: 'staged', outputId: `out_live_${liveStageRequests.length}`,
            usage: { model: 'writer-model', inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 },
          }));
          return;
        }
        if (req.method === 'POST' && /^\/internal\/writing\/jobs\/[^/]+\/commit$/.test(req.url ?? '')) {
          const value = JSON.parse(body) as Record<string, unknown>;
          liveCommitRequests.push(value);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            status: 'committed', outputId: value.outputId, articleId: 41, versionId: 70 + liveCommitRequests.length,
            mode: 'live', usage: { model: 'writer-model', inputTokens: 100, outputTokens: 50 },
            ...(liveCommitNeedsReview ? { needsReview: true, reason: 'Bản nháp còn lỗi chặn; bỏ qua refine tự động.' } : {}),
          }));
          return;
        }
        const variant = req.url?.match(/^\/writing\/groups\/([^/]+)\/variants$/);
        if (req.method === 'POST' && variant) {
          const value = JSON.parse(body) as { voice: string };
          variantsCreated += 1;
          const key = `${variant[1]}:${value.voice}`;
          const articleId = articleIds.get(key) ?? ++nextArticleId;
          articleIds.set(key, articleId);
          const respond = () => {
            res.writeHead(201, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ articleId }));
          };
          if (holdVariantResponses) void variantGate.then(respond);
          else respond();
          return;
        }
        unexpectedPaths.push(`${req.method} ${req.url}`);
        res.writeHead(404);
        res.end('{}');
      });
    });
    await new Promise<void>((resolve) => writer.listen(0, '127.0.0.1', resolve));
    writerUrl = `http://127.0.0.1:${(writer.address() as AddressInfo).port}`;

    const redis = { status: 'ready' } as unknown as Redis;
    const queue = {
      add: jest.fn(async (name: string, data: unknown, options: { jobId: string }) => {
        const existing = queueRows.get(options.jobId);
        if (existing) return existing;
        const row = { name, data };
        queueRows.set(options.jobId, row);
        return row;
      }),
      getJob: jest.fn(async () => undefined),
    } as unknown as Queue;
    serviceEnv = {
      API_KEY: KEY,
      WRITER_URL: writerUrl,
      WRITING_BATCH_MAX_TOPICS: 10,
      WRITING_BATCH_MOCK_ENABLED: true,
      WRITING_BATCH_LIVE_ENABLED: false,
      WRITING_BATCH_PRICING_JSON: '',
    } as Env;
    service = new BatchesService(mongo.db as Db, redis, serviceEnv, queue);
    // The first recovery runs in the background: let it finish, or it may pick up a batch the test is still creating.
    const recover = jest.spyOn(service as unknown as { recover(): Promise<void> }, 'recover');
    await service.onModuleInit();
    await recover.mock.results[0].value;
    recover.mockRestore();
  });

  afterEach(async () => {
    await service.onApplicationShutdown();
    writer.closeAllConnections();
    await new Promise<void>((resolve) => writer.close(() => resolve()));
    await mongo.close();
  });

  it("enforces the configured topic limit and advertises it", async () => {
    serviceEnv.WRITING_BATCH_MAX_TOPICS = 3;
    const topics = Array.from({ length: 4 }, (_, i) => ({ keyword: "Chủ đề " + i }));
    const over = { ...selection, topics };
    await expect(service.preview(over)).rejects.toMatchObject({ status: 422, message: "Tối đa 3 chủ đề mỗi lượt" });
    const within = { ...selection, topics: topics.slice(0, 3) };
    await expect(service.preview(within)).resolves.toMatchObject({ topicCount: 3 });
    await expect(service.create('local@seo-tool', {
      ...over, requestId: '00000000-0000-4000-8000-000000000097',
      confirmation: { estimateVersion: 'a'.repeat(64), costCap: 0 },
    })).rejects.toMatchObject({ status: 422, message: "Tối đa 3 chủ đề mỗi lượt" });
    await expect(service.capabilities()).resolves.toMatchObject({ maxTopics: 3 });
  });

  async function createInput(
    requestId: string,
    value: { topics: { keyword: string; clusterId?: number; notes?: string }[]; voices: string[] } = selection,
  ) {
    const estimate = await service.preview(value);
    return {
      ...value,
      requestId,
      confirmation: { estimateVersion: estimate.estimateVersion, costCap: 0 as const },
    };
  }

  it('creates and replays one mock batch, persisting a valid four-section snapshot', async () => {
    const input = await createInput('00000000-0000-4000-8000-000000000001');
    const preview = await service.preview(selection);
    expect(preview).toMatchObject({ mode: 'mock', canRun: true, estimatedCost: 0, costCap: 0, articleCount: 2 });

    const first = await service.create('local@seo-tool', input);
    const replay = await service.create('local@seo-tool', input);
    const batch = await service.get(first.batchId, 'local@seo-tool');

    expect(first.status).toBe('queued');
    expect(replay.batchId).toBe(first.batchId);
    expect(batch.groups).toHaveLength(1);
    expect(batch.groups[0].articles).toHaveLength(2);
    expect(batch.groups[0].articles[0]).toMatchObject({ status: 'queued', totalSections: 4 });
    expect(groupsCreated).toBe(1);
    expect(variantsCreated).toBe(2);
    expect(unexpectedPaths).toEqual([]);
    expect(TopicSnapshotSchema.parse(snapshotsSeen[0]).sections).toHaveLength(4);
    expect(TopicSnapshotSchema.parse(snapshotsSeen[0]).sections[0]).toMatchObject({
      sectionId: expect.stringMatching(/^sec_[a-f0-9]{16}$/),
      level: 2,
      evidenceIds: [],
      targets: [],
    });
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: first.batchId, sectionOrder: 0 });
    expect(work).toMatchObject({ mode: 'mock', status: 'queued', expectedVersionId: null });
    expect(queueRows.size).toBe(2);
  });

  it('runs four mock sections in order, with two FAQ prompts', async () => {
    const created = await service.create('local@seo-tool', await createInput(
      '00000000-0000-4000-8000-000000000099', { ...selection, voices: ['tu_van'] },
    ));
    const jobs = await mongo.db.collection<{ _id: string }>('writing_batch_jobs')
      .find({ batchId: created.batchId }).sort({ sectionOrder: 1 }).toArray();
    expect(jobs).toHaveLength(4);
    expect(TopicSnapshotSchema.parse(snapshotsSeen[0]).faq).toHaveLength(2);
    for (const job of jobs) {
      await service.processQueueJob({ workId: job._id, attempt: 1, phase: 'stage' });
      await service.processQueueJob({ workId: job._id, attempt: 1, phase: 'commit' });
    }
    const done = await service.get(created.batchId, 'local@seo-tool');
    expect(done.status).toBe('completed');
    expect(done.groups[0].articles[0]).toMatchObject({ completedSections: 4, totalSections: 4 });
  });

  it('rejects reuse of an owner requestId for a different normalized payload', async () => {
    const requestId = '00000000-0000-4000-8000-000000000002';
    const first = await service.create('local@seo-tool', await createInput(requestId));
    const different = await createInput(requestId, {
      topics: [{ keyword: 'màng PE', clusterId: 13, notes: '' }],
      voices: ['tu_van'],
    });

    await expect(service.create('local@seo-tool', different)).rejects.toMatchObject({ status: 409 });
    expect(groupsCreated).toBe(1);
    expect(first.batchId).toBeTruthy();
  });

  it('cancels queued work and retries only a failed article once', async () => {
    const input = await createInput('00000000-0000-4000-8000-000000000003');
    const created = await service.create('local@seo-tool', input);
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: created.batchId, sectionOrder: 0 });
    await mongo.db.collection('writing_batch_jobs').updateOne(
      { _id: work!._id },
      { $set: { status: 'failed', reason: 'mock transport failure' } },
    );

    const retried = await service.retry(created.batchId, 'local@seo-tool', { articleIds: [work!.articleId] });
    expect(retried.groups[0].articles.find((article) => article.articleId === work!.articleId))
      .toMatchObject({ status: 'queued', canRetry: false });
    expect(queueRows.size).toBe(3);

    const cancelled = await service.cancel(created.batchId, 'local@seo-tool');
    expect(cancelled.status).toBe('cancelled');
    await expect(service.retry(created.batchId, 'local@seo-tool', { articleIds: [work!.articleId] }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('retries only one failed article in a ten-topic batch', async () => {
    const topics = Array.from({ length: 10 }, (_, i) => ({ keyword: 'chủ đề ' + i, notes: '' }));
    const owner = 'local@seo-tool';
    const created = await service.create(owner, await createInput(
      '00000000-0000-4000-8000-000000000098', { ...selection, topics },
    ));
    const work = mongo.db.collection('writing_batch_jobs');
    const first = await work.findOne({ batchId: created.batchId, sectionOrder: 0 });
    await work.updateOne({ _id: first!._id }, { $set: { status: 'failed' } });
    const before = new Set(queueRows.keys());
    const result = await service.retry(created.batchId, owner, { articleIds: [first!.articleId] });
    expect(result.groups.flatMap(group => group.articles)).toHaveLength(20);
    expect([...queueRows.keys()].filter(key => !before.has(key))).toEqual([String(first!._id) + '-a2']);
  });

  it('defaults mock execution off while keeping existing batches readable and cancellable', async () => {
    const created = await service.create(
      'writer-a@team.test',
      await createInput('00000000-0000-4000-8000-000000000004'),
    );
    serviceEnv.WRITING_BATCH_MOCK_ENABLED = false;

    expect(await service.capabilities()).toMatchObject({ mode: 'mock', canRun: false });
    expect((await service.preview(selection)).canRun).toBe(false);
    expect((await service.get(created.batchId, 'writer-a@team.test')).batchId).toBe(created.batchId);
    expect((await service.list('writer-a@team.test')).batches.map(({ batchId }) => batchId)).toContain(created.batchId);
    expect((await service.cancel(created.batchId, 'writer-a@team.test')).status).toBe('cancelled');
    await expect(service.retry(created.batchId, 'writer-a@team.test', { articleIds: [41] })).rejects.toMatchObject({ status: 503 });

    const disabledInput = await createInput('00000000-0000-4000-8000-000000000005');
    await expect(service.create('local@seo-tool', disabledInput)).rejects.toMatchObject({ status: 503 });
    expect(groupsCreated).toBe(1);
  });

  it('does not enqueue work when cancel races duplicate batch preparation', async () => {
    holdVariantResponses = true;
    variantGate = new Promise<void>((resolve) => { releaseVariants = resolve; });
    const requestId = '00000000-0000-4000-8000-000000000006';
    const input = await createInput(requestId);
    const first = service.create('local@seo-tool', input);
    await waitForVariantCount(1);
    const replay = service.create('local@seo-tool', input);
    await waitForVariantCount(2);
    const batch = await mongo.db.collection('writing_batches').findOne({ requestId });
    expect(batch?.status).toBe('preparing');

    const cancelled = await service.cancel(String(batch!._id), 'local@seo-tool');
    releaseVariants();
    const [firstResult, replayResult] = await Promise.all([first, replay]);

    expect(cancelled.status).toBe('cancelled');
    expect(firstResult.batchId).toBe(String(batch!._id));
    expect(replayResult.batchId).toBe(String(batch!._id));
    expect(firstResult.status).toBe('cancelled');
    expect(replayResult.status).toBe('cancelled');
    const work = await mongo.db.collection('writing_batch_jobs').find({ batchId: String(batch!._id) }).toArray();
    expect(work).toHaveLength(8);
    expect(work.every(({ status }) => status === 'cancelled')).toBe(true);
    expect(queueRows.size).toBe(0);
  });

  it('does not expose or mutate another owner batch', async () => {
    const created = await service.create(
      'owner-a@team.test', await createInput('00000000-0000-4000-8000-000000000099'),
    );

    expect((await service.list('owner-b@team.test')).batches).toEqual([]);
    await expect(service.get(created.batchId, 'owner-b@team.test')).rejects.toMatchObject({ status: 404 });
    await expect(service.cancel(created.batchId, 'owner-b@team.test')).rejects.toMatchObject({ status: 404 });
    await expect(service.retry(created.batchId, 'owner-b@team.test', { articleIds: [41] }))
      .rejects.toMatchObject({ status: 404 });
    expect((await service.get(created.batchId, 'owner-a@team.test')).batchId).toBe(created.batchId);
  });

  it('bounds Redis readiness and does not accumulate pending connection checks', async () => {
    const redis = new EventEmitter() as EventEmitter & { status: string; connect: jest.Mock };
    redis.status = 'wait';
    redis.connect = jest.fn(() => {
      redis.status = 'connecting';
      return new Promise<void>(() => undefined);
    });
    const bounded = new BatchesService(mongo.db as Db, redis as unknown as Redis, serviceEnv, {} as Queue);

    const started = Date.now();
    expect((await bounded.capabilities()).canRun).toBe(false);
    expect(Date.now() - started).toBeLessThan(1000);
    expect((await bounded.capabilities()).canRun).toBe(false);
    expect(redis.connect).toHaveBeenCalledTimes(1);
    expect(redis.listenerCount('ready')).toBe(0);
    expect(redis.listenerCount('end')).toBe(0);
  });

  it('prices live work and serializes intro plus every frozen section per variant', async () => {
    service.onApplicationShutdown();
    liveReady = true;
    const base = buildMockTopicSnapshot('hộp carton');
    const nextOutlineSection = {
      ...base.outline.sections[0],
      heading: 'Cách chọn hộp carton phù hợp',
      angle: 'Tiêu chí chọn kích thước và kết cấu.',
    };
    const nextSnapshotSection = {
      ...base.sections[0],
      sectionId: `sec_${'2'.repeat(16)}`,
      heading: nextOutlineSection.heading,
      angle: nextOutlineSection.angle,
    };
    liveSnapshot = snapshotWithValidDigest({
      ...base,
      sections: [base.sections[0], nextSnapshotSection],
      outline: { ...base.outline, sections: [base.outline.sections[0], nextOutlineSection] },
    });
    serviceEnv.WRITING_BATCH_LIVE_ENABLED = true;
    serviceEnv.WRITING_BATCH_PRICING_JSON = JSON.stringify({
      provider: 'hupuna-gateway',
      model: 'writer-model',
      currency: 'USD',
      effectiveDate: '2026-01-01',
      inputTokenLimit: 1000,
      outputTokenLimit: 500,
      maxBatchCost: 1,
      usdPerMillion: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    });

    const settlements: { callId: string; cost: number; usage?: Record<string, unknown> }[] = [];
    let configuredCap = 0;
    const budget = {
      configureBatch: jest.fn(async (_batchId: string, cap: number) => { configuredCap = cap; return true; }),
      reserve: jest.fn(async () => ({ status: 'reserved' as const })),
      settle: jest.fn(async (callId: string, cost: number, usage?: Record<string, unknown>) => {
        settlements.push({ callId, cost, usage });
        return true;
      }),
      release: jest.fn(async () => true),
      markUncertain: jest.fn(async () => true),
      summary: jest.fn(async () => ({
        costCap: configuredCap,
        reservedCost: 0,
        actualCost: settlements.reduce((sum, item) => sum + item.cost, 0),
        unresolvedCalls: 0,
        currency: 'USD' as const,
      })),
    };
    const queue = {
      add: jest.fn(async (name: string, data: unknown, options: { jobId: string }) => {
        const row = { name, data };
        queueRows.set(options.jobId, row);
        return row;
      }),
      getJob: jest.fn(async () => undefined),
    } as unknown as Queue;
    service = new BatchesService(
      mongo.db as Db,
      { status: 'ready' } as unknown as Redis,
      serviceEnv,
      queue,
      budget,
    );
    await service.onModuleInit();

    const liveSelection = {
      mode: 'live' as const,
      topics: [{ keyword: 'hộp carton', snapshotId: liveSnapshot.snapshotId, notes: '' }],
      voices: ['tu_van' as const],
    };
    const requested = { ...liveSelection, voices: ['tu_van', 'chuyen_gia'] };
    const one = await service.preview({ ...requested, topics: [{ keyword: 'chủ đề 0' }] });
    const ten = await service.preview({ ...requested, topics: Array.from({ length: 10 }, (_, i) => ({ keyword: 'chủ đề ' + i })) });
    // One outline preparation plus 15 writing calls per voice, at 0.0065 USD per call.
    expect(one.estimatedCost).toBeCloseTo((1 + 2 * 15) * 0.0065, 8);
    expect(ten.articleCount).toBe(20);
    expect(ten.estimatedCost).toBeCloseTo(one.estimatedCost * 10, 8);
    expect(ten.canRun).toBe(false);
    const preview = await service.preview(liveSelection);
    expect(preview).toMatchObject({ mode: 'live', priceStatus: 'known', currency: 'USD', canRun: true });
    expect(preview.estimatedCost).toBe(0.026);
    expect(preview.costCap).toBe(0.026);
    const created = await service.create('local@seo-tool', {
      ...liveSelection,
      requestId: '00000000-0000-4000-8000-000000000101',
      confirmation: { estimateVersion: preview.estimateVersion, costCap: preview.costCap },
    });
    expect(created).toMatchObject({ mode: 'live', budget: { currency: 'USD', costCap: 0.026 } });

    const works = await mongo.db.collection('writing_batch_jobs')
      .find({ batchId: created.batchId }).sort({ sectionOrder: 1 }).toArray();
    expect(works.map(({ sectionId, status }) => [sectionId, status])).toEqual([
      ['intro', 'queued'],
      [liveSnapshot.sections[0].sectionId, 'waiting'],
      [liveSnapshot.sections[1].sectionId, 'waiting'],
      ['refine', 'waiting'],
    ]);
    const expectedVersions: (number | null)[] = [];
    for (let index = 0; index < works.length; index += 1) {
      const work = await mongo.db.collection('writing_batch_jobs').findOne({ _id: works[index]._id });
      expectedVersions.push(work!.expectedVersionId);
      await service.processQueueJob({ workId: String(work!._id), attempt: 1, phase: 'stage' });
      const committing = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
      expect(committing?.status).toBe('committing');
      await service.processQueueJob({ workId: String(work!._id), attempt: 1, phase: 'commit' });
    }

    expect(expectedVersions).toEqual([null, 71, 72, 73]);
    expect(liveStageRequests).toHaveLength(4);
    expect(liveStageRequests.map(({ sectionId }) => sectionId)).toEqual([
      'intro', liveSnapshot.sections[0].sectionId, liveSnapshot.sections[1].sectionId, 'refine',
    ]);
    expect(liveStageRequests.map(({ callId }) => callId).every((callId) => typeof callId === 'string')).toBe(true);
    expect(liveStageRequests[0]).toMatchObject({
      mode: 'live',
      grant: { provider: 'hupuna-gateway', model: 'writer-model', inputTokenLimit: 1000, outputTokenLimit: 500 },
    });
    expect(new Set(liveStageRequests.map(({ callId }) => callId)).size).toBe(4);
    expect(budget.reserve).toHaveBeenCalledTimes(4);
    expect(budget.settle).toHaveBeenCalledTimes(4);
    expect(settlements.reduce((sum, item) => sum + item.cost, 0)).toBe(0.0024);
    expect((await service.get(created.batchId, 'local@seo-tool')).status).toBe('completed');
    expect((await service.get(created.batchId, 'local@seo-tool')).budget).toMatchObject({ actualCost: 0.0024, unresolvedCalls: 0 });
    expect(unexpectedPaths).toEqual([]);

    liveCommitNeedsReview = true;
    const secondPreview = await service.preview(liveSelection);
    const second = await service.create('local@seo-tool', {
      ...liveSelection,
      requestId: '00000000-0000-4000-8000-000000000102',
      confirmation: { estimateVersion: secondPreview.estimateVersion, costCap: secondPreview.costCap },
    });
    const secondWorks = await mongo.db.collection('writing_batch_jobs')
      .find({ batchId: second.batchId }).sort({ sectionOrder: 1 }).toArray();
    for (const work of secondWorks.slice(0, -1)) {
      await service.processQueueJob({ workId: String(work._id), attempt: 1, phase: 'stage' });
      await service.processQueueJob({ workId: String(work._id), attempt: 1, phase: 'commit' });
    }
    const skippedRefine = await mongo.db.collection('writing_batch_jobs')
      .findOne({ _id: secondWorks[secondWorks.length - 1]!._id });
    expect(skippedRefine).toMatchObject({ status: 'failed', retryDisabled: true, reason: expect.stringContaining('lỗi chặn') });
    expect(liveStageRequests.slice(4).map(({ sectionId }) => sectionId)).toEqual([
      'intro', liveSnapshot.sections[0].sectionId, liveSnapshot.sections[1].sectionId,
    ]);
    expect((await service.get(second.batchId, 'local@seo-tool')).status).toBe('partial');
  });

  it.each([12, 13])('checks the live limit for a saved outline with %s sections', async (count) => {
    liveReady = true;
    serviceEnv.WRITING_BATCH_LIVE_ENABLED = true;
    serviceEnv.WRITING_BATCH_PRICING_JSON = JSON.stringify({
      provider: 'hupuna-gateway', model: 'writer-model', currency: 'USD', effectiveDate: '2026-01-01',
      inputTokenLimit: 1000, outputTokenLimit: 500, maxBatchCost: 1,
      usdPerMillion: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    });
    const base = buildMockTopicSnapshot('hộp carton');
    const sections = Array.from({ length: count }, (_, index) => ({
      ...base.outline.sections[0],
      heading: `Mục ${index + 1}`,
      level: index % 3 === 0 ? 2 as const : 3 as const,
    }));
    liveSnapshot = snapshotWithValidDigest({
      ...base,
      outline: { ...base.outline, sections },
      sections: sections.map(({ heading, level }, index) => ({
        ...base.sections[0], sectionId: `sec_${index.toString(16).padStart(16, '0')}`, heading, level,
      })),
    });
    const subject = new BatchesService(
      mongo.db, { status: 'ready' } as Redis, serviceEnv, {} as Queue,
      new BudgetService(mongo.db, mongo.client),
    );
    const preview = await subject.preview({
      mode: 'live',
      topics: [{ keyword: 'hộp carton', snapshotId: liveSnapshot.snapshotId }],
      voices: ['tu_van'],
    });
    if (count === 12) {
      expect(preview).toMatchObject({ canRun: true, estimatedCost: 0.091 });
    } else {
      expect(preview).toMatchObject({
        canRun: false,
        reason: 'Saved outline exceeds the 12-section live budget.',
      });
    }
  });

  it('keeps live preview unrunnable when pricing is missing and mock remains the default', async () => {
    liveReady = true;
    serviceEnv.WRITING_BATCH_LIVE_ENABLED = true;
    serviceEnv.WRITING_BATCH_PRICING_JSON = '';
    const livePreview = await service.preview({
      mode: 'live',
      topics: [{ keyword: 'hộp carton', snapshotId: `snap_${'a'.repeat(32)}` }],
      voices: ['tu_van'],
    });
    expect(livePreview).toMatchObject({ mode: 'live', priceStatus: 'unavailable', canRun: false, costCap: 0 });
    expect(await service.capabilities()).toMatchObject({ mode: 'mock', live: { canRun: false } });

    const mock = await service.preview({ topics: [{ keyword: 'hộp carton' }] });
    expect(mock).toMatchObject({ mode: 'mock', priceStatus: 'disabled', estimatedCost: 0, costCap: 0 });
  });

  it('prepares direct keyword topics through the durable queue, budgets worst case, and recovers an ambiguous response by GET only', async () => {
    liveReady = true;
    liveSnapshot = buildMockTopicSnapshot('existing outline');
    serviceEnv.WRITING_BATCH_LIVE_ENABLED = true;
    serviceEnv.WRITING_BATCH_PRICING_JSON = JSON.stringify({
      provider: 'hupuna-gateway', model: 'writer-model', currency: 'USD', effectiveDate: '2026-01-01',
      inputTokenLimit: 1000, outputTokenLimit: 500, maxBatchCost: 1,
      usdPerMillion: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    });
    const charges: number[] = [];
    const budget = {
      configureBatch: jest.fn(async () => true),
      reserve: jest.fn(async () => ({ status: 'reserved' as const })),
      settle: jest.fn(async (_id: string, cost: number) => { charges.push(cost); return true; }),
      release: jest.fn(async () => true), markUncertain: jest.fn(async () => true),
      summary: jest.fn(async () => ({ costCap: 1, reservedCost: 0, actualCost: charges.reduce((a, b) => a + b, 0), unresolvedCalls: 0, currency: 'USD' as const })),
    };
    service = new BatchesService(mongo.db as Db, { status: 'ready' } as unknown as Redis, serviceEnv, {
      add: jest.fn(async (name: string, data: unknown, options: { jobId: string }) => {
        const result = { name, data }; queueRows.set(options.jobId, result); return result;
      }), getJob: jest.fn(async () => undefined),
    } as unknown as Queue, budget);
    await service.onModuleInit();

    const input = { mode: 'live' as const, topics: [
      { keyword: 'existing outline', snapshotId: liveSnapshot.snapshotId, notes: '' },
      { keyword: 'hộp carton', notes: 'Bao bì vận chuyển' },
    ], voices: ['tu_van' as const] };
    const preview = await service.preview(input);
    expect(preview.estimatedCost).toBe(0.1235);
    const created = await service.create('local@seo-tool', {
      ...input, requestId: '00000000-0000-4000-8000-000000000303',
      confirmation: { estimateVersion: preview.estimateVersion, costCap: preview.costCap },
    });
    expect(created.status).toBe('preparing');
    expect(await mongo.db.collection('writing_batch_jobs').countDocuments({ batchId: created.batchId })).toBe(0);
    const prep = await mongo.db.collection('writing_batch_preparations').findOne({ batchId: created.batchId });
    expect(prep).toBeTruthy();
    dropTopicPrepareResponse = true;
    await service.processQueueJob({ workId: String(prep!._id), attempt: 1, phase: 'stage' });
    expect(topicPrepareRequests).toHaveLength(1);
    expect(topicPrepareReads).toEqual([`${prep!._id}:1`]);
    expect(await mongo.db.collection('writing_batch_preparations').findOne({ _id: prep!._id })).toMatchObject({ status: 'prepared' });
    expect(await mongo.db.collection('writing_batch_jobs').countDocuments({ batchId: created.batchId })).toBeGreaterThan(0);
    expect((await mongo.db.collection<{ _id: string; groups: unknown[] }>('writing_batches').findOne({ _id: created.batchId }))?.groups).toHaveLength(2);
    expect(charges).toHaveLength(1);
    expect(unexpectedPaths).toEqual([]);

    topicPrepareMode = 'needs_review';
    const reviewInput = { ...input, topics: [{ keyword: 'màng PE công nghiệp', notes: '' }], requestId: '00000000-0000-4000-8000-000000000304' };
    const reviewPreview = await service.preview(reviewInput);
    const reviewBatch = await service.create('local@seo-tool', {
      ...reviewInput, confirmation: { estimateVersion: reviewPreview.estimateVersion, costCap: reviewPreview.costCap },
    });
    const reviewPrep = await mongo.db.collection('writing_batch_preparations').findOne({ batchId: reviewBatch.batchId });
    await service.processQueueJob({ workId: String(reviewPrep!._id), attempt: 1, phase: 'stage' });
    expect(await service.get(reviewBatch.batchId, 'local@seo-tool')).toMatchObject({ status: 'failed', reason: 'BLOCKING_RULES', groups: [] });
    expect(await mongo.db.collection('writing_batch_jobs').countDocuments({ batchId: reviewBatch.batchId })).toBe(0);

    topicPrepareMode = 'prepared';
    const cancelInput = { ...input, topics: [{ keyword: 'băng keo giấy', notes: '' }], requestId: '00000000-0000-4000-8000-000000000305' };
    const cancelPreview = await service.preview(cancelInput);
    const cancelBatch = await service.create('local@seo-tool', {
      ...cancelInput, confirmation: { estimateVersion: cancelPreview.estimateVersion, costCap: cancelPreview.costCap },
    });
    const cancelPrep = await mongo.db.collection('writing_batch_preparations').findOne({ batchId: cancelBatch.batchId });
    await service.cancel(cancelBatch.batchId, 'local@seo-tool');
    const postCount = topicPrepareRequests.length;
    await service.processQueueJob({ workId: String(cancelPrep!._id), attempt: 1, phase: 'stage' });
    expect(topicPrepareRequests).toHaveLength(postCount);
    expect(await service.get(cancelBatch.batchId, 'local@seo-tool')).toMatchObject({ status: 'cancelled', groups: [] });

    // The POST and the read-back both fail, then recovery finds the finished outline.
    const slowInput = { ...input, topics: [{ keyword: 'màng xốp hơi', notes: '' }], requestId: '00000000-0000-4000-8000-000000000306' };
    const slowPreview = await service.preview(slowInput);
    const slowBatch = await service.create('local@seo-tool', {
      ...slowInput, confirmation: { estimateVersion: slowPreview.estimateVersion, costCap: slowPreview.costCap },
    });
    const slowPrep = await mongo.db.collection('writing_batch_preparations').findOne({ batchId: slowBatch.batchId });
    failTopicReadOnce = true;
    await service.processQueueJob({ workId: String(slowPrep!._id), attempt: 1, phase: 'stage' });
    expect(await mongo.db.collection<{ _id: string; stopReason?: string }>('writing_batches').findOne({ _id: slowBatch.batchId }))
      .toHaveProperty('stopReason');
    await mongo.db.collection<{ _id: string }>('writing_batch_preparations')
      .updateOne({ _id: String(slowPrep!._id) }, { $set: { leaseUntil: new Date(0) } });
    await service['recover']();
    expect(await mongo.db.collection<{ _id: string; stopReason?: string }>('writing_batches').findOne({ _id: slowBatch.batchId }))
      .not.toHaveProperty('stopReason');
    dropTopicPrepareResponse = true;

    const source = await mongo.db.collection<{ _id: string; priceVersion: string }>('writing_batches').findOne({ _id: created.batchId });
    await mongo.db.collection<{ _id: string; [key: string]: unknown }>('writing_batches').insertOne({
      _id: 'wb_crash_before_prep_insert', owner: 'local@seo-tool', requestId: 'crash-prep', requestHash: 'crash-prep',
      selection: { mode: 'live', topics: [{ keyword: 'túi PE', notes: '' }], voices: ['tu_van'] }, mode: 'live',
      priceVersion: source!.priceVersion, estimatedCost: 0.104, costCap: 0.104, status: 'preparing', groups: [],
      cancelRequested: false, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    await service['recover']();
    expect(await mongo.db.collection('writing_batch_preparations').findOne({ batchId: 'wb_crash_before_prep_insert' }))
      .toMatchObject({ status: 'queued', keyword: 'túi PE' });
  });

  it('reads and completes pre-mode mock records using the legacy one-work-item shape', async () => {
    const batchId = 'wb_legacy_mock';
    const workId = 'wbw_legacy_mock';
    await mongo.db.collection<{ _id: string } & Record<string, unknown>>('writing_batches').insertOne({
      _id: batchId,
      owner: 'local@seo-tool',
      requestId: 'legacy-request',
      requestHash: 'legacy-hash',
      selection: { topics: [{ keyword: 'hộp carton', notes: '' }], voices: ['tu_van'] },
      status: 'queued',
      groups: [{
        groupId: 'grp_legacy', snapshotId: `snap_${'a'.repeat(32)}`, keyword: 'hộp carton',
        articles: [{ articleId: 91, tone: 'tu_van', workId }],
      }],
      cancelRequested: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await mongo.db.collection<{ _id: string } & Record<string, unknown>>('writing_batch_jobs').insertOne({
      _id: workId,
      batchId,
      groupId: 'grp_legacy',
      snapshotId: `snap_${'a'.repeat(32)}`,
      articleId: 91,
      tone: 'tu_van',
      sectionId: 'sec_legacy',
      expectedVersionId: null,
      status: 'queued',
      attempt: 1,
      leaseToken: null,
      leaseUntil: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    expect(await service.get(batchId, 'local@seo-tool')).toMatchObject({
      mode: 'mock',
      groups: [{ articles: [{ articleId: 91, totalSections: 1, completedSections: 0, status: 'queued' }] }],
    });
    await service.processQueueJob({ workId, attempt: 1, phase: 'stage' });
    await service.processQueueJob({ workId, attempt: 1, phase: 'commit' });
    expect(await service.get(batchId, 'local@seo-tool')).toMatchObject({
      mode: 'mock', status: 'completed',
      groups: [{ articles: [{ articleId: 91, totalSections: 1, completedSections: 1, status: 'ready' }] }],
    });
  });
});

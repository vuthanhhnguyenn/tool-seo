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
        const snapshotPath = req.url?.match(/^\/internal\/writing\/jobs\/snapshots\/(snap_[a-f0-9]{32})$/);
        if (req.method === 'GET' && snapshotPath) {
          res.writeHead(liveSnapshot?.snapshotId === snapshotPath[1] ? 200 : 404, { 'content-type': 'application/json' });
          res.end(JSON.stringify(liveSnapshot?.snapshotId === snapshotPath[1] ? liveSnapshot : {}));
          return;
        }
        if (req.method === 'POST' && req.url === '/writing/groups') {
          const value = JSON.parse(body) as { batchId: string; snapshot?: unknown; snapshotId?: string };
          const snapshot = value.snapshot ?? (value.snapshotId === liveSnapshot?.snapshotId ? liveSnapshot : undefined);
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
      WRITING_BATCH_MOCK_ENABLED: true,
      WRITING_BATCH_LIVE_ENABLED: false,
      WRITING_BATCH_PRICING_JSON: '',
    } as Env;
    service = new BatchesService(mongo.db as Db, redis, serviceEnv, queue);
    await service.onModuleInit();
  });

  afterEach(async () => {
    await service.onApplicationShutdown();
    writer.closeAllConnections();
    await new Promise<void>((resolve) => writer.close(() => resolve()));
    await mongo.close();
  });

  async function createInput(requestId: string, value = selection) {
    const estimate = await service.preview(value);
    return {
      ...value,
      requestId,
      confirmation: { estimateVersion: estimate.estimateVersion, costCap: 0 as const },
    };
  }

  it('creates and replays one mock batch, persisting a valid one-section snapshot', async () => {
    const input = await createInput('00000000-0000-4000-8000-000000000001');
    const preview = await service.preview(selection);
    expect(preview).toMatchObject({ mode: 'mock', canRun: true, estimatedCost: 0, costCap: 0, articleCount: 2 });

    const first = await service.create('local@seo-tool', input);
    const replay = await service.create('local@seo-tool', input);
    const batch = await service.get(first.batchId);

    expect(first.status).toBe('queued');
    expect(replay.batchId).toBe(first.batchId);
    expect(batch.groups).toHaveLength(1);
    expect(batch.groups[0].articles).toHaveLength(2);
    expect(batch.groups[0].articles[0]).toMatchObject({ status: 'queued', totalSections: 1 });
    expect(groupsCreated).toBe(1);
    expect(variantsCreated).toBe(2);
    expect(unexpectedPaths).toEqual([]);
    expect(TopicSnapshotSchema.parse(snapshotsSeen[0]).sections).toHaveLength(1);
    expect(TopicSnapshotSchema.parse(snapshotsSeen[0]).sections[0]).toMatchObject({
      sectionId: expect.stringMatching(/^sec_[a-f0-9]{16}$/),
      level: 2,
      evidenceIds: [],
      targets: [],
    });
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: first.batchId });
    expect(work).toMatchObject({ mode: 'mock', status: 'queued', expectedVersionId: null });
    expect(queueRows.size).toBe(2);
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
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: created.batchId });
    await mongo.db.collection('writing_batch_jobs').updateOne(
      { _id: work!._id },
      { $set: { status: 'failed', reason: 'mock transport failure' } },
    );

    const retried = await service.retry(created.batchId, { articleIds: [work!.articleId] });
    expect(retried.groups[0].articles.find((article) => article.articleId === work!.articleId))
      .toMatchObject({ status: 'queued', canRetry: false });
    expect(queueRows.size).toBe(3);

    const cancelled = await service.cancel(created.batchId);
    expect(cancelled.status).toBe('cancelled');
    await expect(service.retry(created.batchId, { articleIds: [work!.articleId] }))
      .rejects.toMatchObject({ status: 409 });
  });

  it('defaults mock execution off while keeping existing batches readable and cancellable', async () => {
    const created = await service.create(
      'writer-a@team.test',
      await createInput('00000000-0000-4000-8000-000000000004'),
    );
    serviceEnv.WRITING_BATCH_MOCK_ENABLED = false;

    expect(await service.capabilities()).toMatchObject({ mode: 'mock', canRun: false });
    expect((await service.preview(selection)).canRun).toBe(false);
    expect((await service.get(created.batchId)).batchId).toBe(created.batchId);
    expect((await service.list()).batches.map(({ batchId }) => batchId)).toContain(created.batchId);
    expect((await service.cancel(created.batchId)).status).toBe('cancelled');
    await expect(service.retry(created.batchId, { articleIds: [41] })).rejects.toMatchObject({ status: 503 });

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

    const cancelled = await service.cancel(String(batch!._id));
    releaseVariants();
    const [firstResult, replayResult] = await Promise.all([first, replay]);

    expect(cancelled.status).toBe('cancelled');
    expect(firstResult.batchId).toBe(String(batch!._id));
    expect(replayResult.batchId).toBe(String(batch!._id));
    expect(firstResult.status).toBe('cancelled');
    expect(replayResult.status).toBe('cancelled');
    const work = await mongo.db.collection('writing_batch_jobs').find({ batchId: String(batch!._id) }).toArray();
    expect(work).toHaveLength(2);
    expect(work.every(({ status }) => status === 'cancelled')).toBe(true);
    expect(queueRows.size).toBe(0);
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
    const preview = await service.preview(liveSelection);
    expect(preview).toMatchObject({ mode: 'live', priceStatus: 'known', currency: 'USD', canRun: true });
    expect(preview.estimatedCost).toBe(0.0195);
    expect(preview.costCap).toBe(0.0195);
    const created = await service.create('local@seo-tool', {
      ...liveSelection,
      requestId: '00000000-0000-4000-8000-000000000101',
      confirmation: { estimateVersion: preview.estimateVersion, costCap: preview.costCap },
    });
    expect(created).toMatchObject({ mode: 'live', budget: { currency: 'USD', costCap: 0.0195 } });

    const works = await mongo.db.collection('writing_batch_jobs')
      .find({ batchId: created.batchId }).sort({ sectionOrder: 1 }).toArray();
    expect(works.map(({ sectionId, status }) => [sectionId, status])).toEqual([
      ['intro', 'queued'],
      [liveSnapshot.sections[0].sectionId, 'waiting'],
      [liveSnapshot.sections[1].sectionId, 'waiting'],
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

    expect(expectedVersions).toEqual([null, 71, 72]);
    expect(liveStageRequests).toHaveLength(3);
    expect(liveStageRequests.map(({ sectionId }) => sectionId)).toEqual([
      'intro', liveSnapshot.sections[0].sectionId, liveSnapshot.sections[1].sectionId,
    ]);
    expect(liveStageRequests.map(({ callId }) => callId).every((callId) => typeof callId === 'string')).toBe(true);
    expect(liveStageRequests[0]).toMatchObject({
      mode: 'live',
      grant: { provider: 'hupuna-gateway', model: 'writer-model', inputTokenLimit: 1000, outputTokenLimit: 500 },
    });
    expect(new Set(liveStageRequests.map(({ callId }) => callId)).size).toBe(3);
    expect(budget.reserve).toHaveBeenCalledTimes(3);
    expect(budget.settle).toHaveBeenCalledTimes(3);
    expect(settlements.reduce((sum, item) => sum + item.cost, 0)).toBe(0.0018);
    expect((await service.get(created.batchId)).status).toBe('completed');
    expect((await service.get(created.batchId)).budget).toMatchObject({ actualCost: 0.0018, unresolvedCalls: 0 });
    expect(unexpectedPaths).toEqual([]);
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

    expect(await service.get(batchId)).toMatchObject({
      mode: 'mock',
      groups: [{ articles: [{ articleId: 91, totalSections: 1, completedSections: 0, status: 'queued' }] }],
    });
    await service.processQueueJob({ workId, attempt: 1, phase: 'stage' });
    await service.processQueueJob({ workId, attempt: 1, phase: 'commit' });
    expect(await service.get(batchId)).toMatchObject({
      mode: 'mock', status: 'completed',
      groups: [{ articles: [{ articleId: 91, totalSections: 1, completedSections: 1, status: 'ready' }] }],
    });
  });
});

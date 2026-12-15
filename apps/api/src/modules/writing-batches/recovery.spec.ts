import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import type { Db } from 'mongodb';
import type { TopicSnapshot } from '@seo/shared';
import { testMongo } from '../../core/db/testing';
import type { Env } from '../../core/config/env';
import type { WritingBatchQueueData } from '../../core/jobs/queues';
import { BatchesService, buildMockTopicSnapshot } from './batches.service';

const KEY = 'k'.repeat(32);
const OWNER = 'local@seo-tool';
const selection = { topics: [{ keyword: 'hộp carton', notes: '' }], voices: ['tu_van'] };

describe('writing batch lease and recovery', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  let writer: Server;
  let service: BatchesService;
  let seen: { method: string; path: string; body: Record<string, unknown> }[];
  let writerUrl: string;
  let holdStage: boolean;
  let staleCommit: boolean;
  let liveSnapshot: TopicSnapshot | null;
  let stageStarted: () => void = () => undefined;
  let waitForRelease: Promise<void> = Promise.resolve();
  let releaseStage: () => void = () => undefined;
  let queued: { name: string; data: WritingBatchQueueData; jobId: string }[];

  beforeEach(async () => {
    mongo = await testMongo();
    seen = [];
    holdStage = false;
    staleCommit = false;
    liveSnapshot = null;
    queued = [];
    writer = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
        const path = req.url ?? '';
        seen.push({ method: req.method ?? '', path, body });
        void (async () => {
          if (req.method === 'GET' && path === '/internal/writing/jobs/health') {
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ mode: 'mock', ready: true, liveReady: true, liveProvider: 'hupuna-gateway', liveModel: 'writer-model' }));
            return;
          }
          const snapshotPath = path.match(/^\/internal\/writing\/jobs\/snapshots\/(snap_[a-f0-9]{32})$/);
          if (req.method === 'GET' && snapshotPath) {
            const found = liveSnapshot?.snapshotId === snapshotPath[1] ? liveSnapshot : null;
            res.writeHead(found ? 200 : 404, { 'content-type': 'application/json' });
            res.end(JSON.stringify(found ?? {}));
            return;
          }
          if (req.method === 'POST' && path === '/writing/groups') {
            res.writeHead(201, { 'content-type': 'application/json' });
            const snapshotId = typeof body.snapshotId === 'string' ? body.snapshotId : (body.snapshot as { snapshotId: string }).snapshotId;
            res.end(JSON.stringify({ id: 'grp_mock_1', snapshotId }));
            return;
          }
          if (req.method === 'POST' && path === '/writing/groups/grp_mock_1/variants') {
            res.writeHead(201, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ articleId: 61 }));
            return;
          }
          if (req.method === 'POST' && path === '/internal/writing/jobs') {
            const live = body.mode === 'live';
            if (holdStage) {
              stageStarted();
              await waitForRelease;
            }
            res.writeHead(202, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
              status: 'staged', outputId: live ? 'out_live_1' : 'out_mock_1',
              usage: live
                ? { model: 'writer-model', inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }
                : { mode: 'mock', inputTokens: 0, outputTokens: 0, cost: 0, currency: 'USD' },
            }));
            return;
          }
          if (req.method === 'POST' && /^\/internal\/writing\/jobs\/[^/]+\/commit$/.test(path)) {
            if (staleCommit) {
              res.writeHead(409, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ code: 'STALE_VERSION' }));
              return;
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
              status: 'committed', outputId: body.outputId, articleId: 61, versionId: 73,
              mode: body.outputId === 'out_live_1' ? 'live' : 'mock',
              usage: body.outputId === 'out_live_1'
                ? { model: 'writer-model', inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 }
                : { mode: 'mock', inputTokens: 0, outputTokens: 0, cost: 0, currency: 'USD' },
            }));
            return;
          }
          res.writeHead(404);
          res.end('{}');
        })();
      });
    });
    await new Promise<void>((resolve) => writer.listen(0, '127.0.0.1', resolve));
    writerUrl = `http://127.0.0.1:${(writer.address() as AddressInfo).port}`;
    const redis = { status: 'ready' } as unknown as Redis;
    const queue = {
      add: jest.fn(async (name: string, data: WritingBatchQueueData, options: { jobId: string }) => {
        queued.push({ name, data, jobId: options.jobId });
        return undefined;
      }),
      getJob: jest.fn(async () => undefined),
    } as unknown as Queue;
    service = new BatchesService(mongo.db as Db, redis, {
      API_KEY: KEY,
      WRITER_URL: writerUrl,
      WRITING_BATCH_MOCK_ENABLED: true,
      WRITING_BATCH_LIVE_ENABLED: true,
    } as Env, queue);
    await service.onModuleInit();
  });

  afterEach(async () => {
    service.onApplicationShutdown();
    writer.closeAllConnections();
    await new Promise<void>((resolve) => writer.close(() => resolve()));
    await mongo.close();
  });

  async function create() {
    const preview = await service.preview(selection);
    return service.create(OWNER, {
      ...selection,
      requestId: randomUUID(),
      confirmation: { estimateVersion: preview.estimateVersion, costCap: 0 },
    });
  }

  async function process(data: WritingBatchQueueData) {
    return service.processQueueJob(data);
  }

  it('stages, accepts and commits one real section with the exact P6.3 lease contract', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId, sectionOrder: 0 });
    await process({ workId: String(work!._id), attempt: 1, phase: 'stage' });

    const accepted = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(accepted).toMatchObject({ status: 'committing', outputId: 'out_mock_1', leaseToken: expect.any(String) });
    expect(seen.find(({ path }) => path === '/internal/writing/jobs')?.body).toEqual({
      jobId: work!._id,
      attempt: 1,
      leaseToken: accepted!.leaseToken,
      snapshotId: work!.snapshotId,
      articleId: 61,
      expectedVersionId: null,
      sectionId: work!.sectionId,
    });
    expect(seen.some(({ path }) => path.endsWith('/commit'))).toBe(false);

    await process({ workId: String(work!._id), attempt: 1, phase: 'commit' });
    const completed = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(completed).toMatchObject({ status: 'completed', versionId: 73, mode: 'mock' });
    const detail = await service.get(batch.batchId, OWNER);
    expect(detail).toMatchObject({
      status: 'queued',
      mode: 'mock',
      groups: [{ articles: [{ status: 'queued', completedSections: 1, totalSections: 4, openUrl: '/writing/61' }] }],
    });
    expect(await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId, sectionOrder: 1 }))
      .toMatchObject({ status: 'queued', expectedVersionId: 73 });
    expect(seen.filter(({ path }) => path === '/internal/writing/jobs/health')).toHaveLength(2);
    expect(seen.some(({ path }) => path.includes('wp-json') || path.includes('/outline'))).toBe(false);
  });

  it('discards a staged response when cancellation wins before lease acceptance', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId, sectionOrder: 0 });
    let signalStarted!: () => void;
    let signalRelease!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    waitForRelease = new Promise<void>((resolve) => { signalRelease = resolve; });
    holdStage = true;
    stageStarted = signalStarted;
    releaseStage = signalRelease;

    const running = process({ workId: String(work!._id), attempt: 1, phase: 'stage' });
    await started;
    await service.cancel(batch.batchId, OWNER);
    releaseStage();
    await running;

    const cancelled = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(cancelled?.status).toBe('cancelled');
    expect(seen.some(({ path }) => path.endsWith('/commit'))).toBe(false);
    expect(queued.some(({ data }) => data.phase === 'commit')).toBe(false);
  });

  it('cancellation wins before dispatch, while an already dispatched live call stays visible', async () => {
    await service.onApplicationShutdown();
    liveSnapshot = buildMockTopicSnapshot('hộp carton');
    const pricing = JSON.stringify({
      provider: 'hupuna-gateway', model: 'writer-model', currency: 'USD', effectiveDate: '2026-01-01',
      inputTokenLimit: 1000, outputTokenLimit: 500, maxBatchCost: 1,
      usdPerMillion: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
    });
    let signalReservation!: () => void;
    let releaseReservation!: () => void;
    const reservationStarted = new Promise<void>((resolve) => { signalReservation = resolve; });
    const reservationGate = new Promise<void>((resolve) => { releaseReservation = resolve; });
    const budget = {
      configureBatch: jest.fn(async () => true),
      reserve: jest.fn(async () => { signalReservation(); await reservationGate; return { status: 'reserved' as const }; }),
      settle: jest.fn(async () => true),
      release: jest.fn(async () => true),
      markUncertain: jest.fn(async () => true),
      summary: jest.fn(async () => ({ costCap: 1, reservedCost: 0, actualCost: 0, unresolvedCalls: 0, currency: 'USD' as const })),
    };
    const redis = { status: 'ready' } as unknown as Redis;
    const queue = {
      add: jest.fn(async (name: string, data: WritingBatchQueueData, options: { jobId: string }) => {
        queued.push({ name, data, jobId: options.jobId });
        return undefined;
      }),
      getJob: jest.fn(async () => undefined),
    } as unknown as Queue;
    service = new BatchesService(mongo.db as Db, redis, {
      API_KEY: KEY, WRITER_URL: writerUrl, WRITING_BATCH_MOCK_ENABLED: true,
      WRITING_BATCH_LIVE_ENABLED: true, WRITING_BATCH_PRICING_JSON: pricing,
    } as Env, queue, budget);
    await service.onModuleInit();

    const outlineInput = { mode: 'live' as const, topics: [{ keyword: liveSnapshot.focusKeyword }], voices: ['tu_van' as const] };
    const outlinePreview = await service.preview(outlineInput);
    const outlineBatch = await service.create(OWNER, {
      ...outlineInput, requestId: randomUUID(),
      confirmation: { estimateVersion: outlinePreview.estimateVersion, costCap: outlinePreview.costCap },
    });
    const preparation = await mongo.db.collection<{ _id: string; attempt: number; callId?: string }>('writing_batch_preparations')
      .findOne({ batchId: outlineBatch.batchId });
    const beforeOutlineDispatch = process({ workId: preparation!._id, attempt: preparation!.attempt, phase: 'stage' });
    await reservationStarted;
    await service.cancel(outlineBatch.batchId, OWNER);
    releaseReservation();
    await beforeOutlineDispatch;
    expect(budget.release).toHaveBeenCalledWith(preparation!.callId);
    expect(seen.some(({ path }) => path === '/internal/writing/batches/topics/prepare')).toBe(false);
    expect(await service.get(outlineBatch.batchId, OWNER)).toMatchObject({ status: 'cancelled', canCancel: false });

    budget.reserve.mockImplementation(async () => ({ status: 'reserved' as const }));
    const input = { mode: 'live' as const, topics: [{ keyword: liveSnapshot.focusKeyword, snapshotId: liveSnapshot.snapshotId }], voices: ['tu_van' as const] };
    const preview = await service.preview(input);
    const active = await service.create(OWNER, {
      ...input, requestId: randomUUID(),
      confirmation: { estimateVersion: preview.estimateVersion, costCap: preview.costCap },
    });
    const next = await mongo.db.collection<{ _id: string; attempt: number } & Record<string, unknown>>('writing_batch_jobs')
      .findOne({ batchId: active.batchId, status: 'queued' });
    let signalStarted!: () => void;
    let signalStageRelease!: () => void;
    const stageRequestStarted = new Promise<void>((resolve) => { signalStarted = resolve; });
    waitForRelease = new Promise<void>((resolve) => { signalStageRelease = resolve; });
    stageStarted = signalStarted;
    holdStage = true;
    const dispatched = process({ workId: next!._id, attempt: next!.attempt, phase: 'stage' });
    await stageRequestStarted;
    const cancelled = await service.cancel(active.batchId, OWNER);
    expect(cancelled).toMatchObject({ status: 'running', canCancel: false, reason: expect.stringContaining('phát sinh chi phí') });
    expect(await mongo.db.collection<{ _id: string }>('writing_batch_jobs').findOne({ _id: next!._id })).toMatchObject({ status: 'running', dispatchAuthorizedAt: expect.any(Date) });
    holdStage = false;
    signalStageRelease();
    await dispatched;
    const committing = await mongo.db.collection<{ _id: string; attempt: number; status: string }>('writing_batch_jobs').findOne({ _id: next!._id });
    expect(committing?.status).toBe('committing');
    await process({ workId: next!._id, attempt: next!.attempt, phase: 'commit' });
    expect(await service.get(active.batchId, OWNER)).toMatchObject({ status: 'partial', canCancel: false });
  });

  it('keeps an accepted commit terminal during cancel and retries it idempotently', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId, sectionOrder: 0 });
    await process({ workId: String(work!._id), attempt: 1, phase: 'stage' });
    await service.cancel(batch.batchId, OWNER);
    const accepted = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(accepted).toMatchObject({ status: 'committing', outputId: 'out_mock_1' });
    await process({ workId: String(work!._id), attempt: 1, phase: 'commit' });
    const completed = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(completed?.status).toBe('completed');
  });

  it('stops commit retries when a manual save has replaced the expected draft', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId, sectionOrder: 0 });
    const job = { workId: String(work!._id), attempt: 1, phase: 'stage' as const };
    await process(job);
    staleCommit = true;
    await process({ ...job, phase: 'commit' });
    expect(await service.get(batch.batchId, OWNER)).toMatchObject({ status: 'failed', groups: [{ articles: [{ canRetry: false }] }] });
    await service['recover']();
    expect(queued.filter(({ data }) => data.phase === 'commit')).toHaveLength(1);
  });

  it('recovers the next paid section after a crash between commit and enqueue', async () => {
    const batch = await create();
    const jobs = mongo.db.collection<{ _id: string; [key: string]: unknown }>('writing_batch_jobs');
    const first = (await jobs.findOne({ batchId: batch.batchId, sectionOrder: 0 }))!;
    await jobs.updateOne({ _id: first._id }, { $set: { mode: 'live', status: 'completed', sectionOrder: 0, versionId: 73 } });
    await jobs.insertOne({ ...first, _id: 'paid-next', mode: 'live', status: 'waiting', sectionOrder: 1, sectionId: 'next-section' });
    await service['recover']();
    expect(await jobs.findOne({ _id: 'paid-next' })).toMatchObject({ status: 'queued', expectedVersionId: 73 });
    expect(queued.some(({ data }) => data.workId === 'paid-next' && data.phase === 'stage')).toBe(true);
  });
});

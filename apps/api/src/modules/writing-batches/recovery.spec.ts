import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import type Redis from 'ioredis';
import type { Db } from 'mongodb';
import { testMongo } from '../../core/db/testing';
import type { Env } from '../../core/config/env';
import type { WritingBatchQueueData } from '../../core/jobs/queues';
import { BatchesService } from './batches.service';

const KEY = 'k'.repeat(32);
const selection = { topics: [{ keyword: 'hộp carton', notes: '' }], voices: ['tu_van'] };

describe('writing batch lease and recovery', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  let writer: Server;
  let service: BatchesService;
  let seen: { method: string; path: string; body: Record<string, unknown> }[];
  let writerUrl: string;
  let holdStage: boolean;
  let staleCommit: boolean;
  let stageStarted: () => void = () => undefined;
  let waitForRelease: Promise<void> = Promise.resolve();
  let releaseStage: () => void = () => undefined;
  let queued: { name: string; data: WritingBatchQueueData; jobId: string }[];

  beforeEach(async () => {
    mongo = await testMongo();
    seen = [];
    holdStage = false;
    staleCommit = false;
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
            res.end(JSON.stringify({ mode: 'mock', ready: true }));
            return;
          }
          if (req.method === 'POST' && path === '/writing/groups') {
            res.writeHead(201, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ id: 'grp_mock_1', snapshotId: (body.snapshot as { snapshotId: string }).snapshotId }));
            return;
          }
          if (req.method === 'POST' && path === '/writing/groups/grp_mock_1/variants') {
            res.writeHead(201, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ articleId: 61 }));
            return;
          }
          if (req.method === 'POST' && path === '/internal/writing/jobs') {
            if (holdStage) {
              stageStarted();
              await waitForRelease;
            }
            res.writeHead(202, { 'content-type': 'application/json' });
            res.end(JSON.stringify({
              status: 'staged', outputId: 'out_mock_1',
              usage: { mode: 'mock', inputTokens: 0, outputTokens: 0, cost: 0, currency: 'USD' },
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
              mode: 'mock', usage: { mode: 'mock', inputTokens: 0, outputTokens: 0, cost: 0, currency: 'USD' },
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
    return service.create('local@seo-tool', {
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
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId });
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
    const detail = await service.get(batch.batchId);
    expect(detail).toMatchObject({
      status: 'completed',
      mode: 'mock',
      groups: [{ articles: [{ status: 'ready', completedSections: 1, totalSections: 1, openUrl: '/writing/61' }] }],
    });
    expect(seen.filter(({ path }) => path === '/internal/writing/jobs/health')).toHaveLength(2);
    expect(seen.some(({ path }) => path.includes('wp-json') || path.includes('/outline'))).toBe(false);
  });

  it('discards a staged response when cancellation wins before lease acceptance', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId });
    let signalStarted!: () => void;
    let signalRelease!: () => void;
    const started = new Promise<void>((resolve) => { signalStarted = resolve; });
    waitForRelease = new Promise<void>((resolve) => { signalRelease = resolve; });
    holdStage = true;
    stageStarted = signalStarted;
    releaseStage = signalRelease;

    const running = process({ workId: String(work!._id), attempt: 1, phase: 'stage' });
    await started;
    await service.cancel(batch.batchId);
    releaseStage();
    await running;

    const cancelled = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(cancelled?.status).toBe('cancelled');
    expect(seen.some(({ path }) => path.endsWith('/commit'))).toBe(false);
    expect(queued.some(({ data }) => data.phase === 'commit')).toBe(false);
  });

  it('keeps an accepted commit terminal during cancel and retries it idempotently', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId });
    await process({ workId: String(work!._id), attempt: 1, phase: 'stage' });
    await service.cancel(batch.batchId);
    const accepted = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(accepted).toMatchObject({ status: 'committing', outputId: 'out_mock_1' });
    await process({ workId: String(work!._id), attempt: 1, phase: 'commit' });
    const completed = await mongo.db.collection('writing_batch_jobs').findOne({ _id: work!._id });
    expect(completed?.status).toBe('completed');
  });

  it('stops commit retries when a manual save has replaced the expected draft', async () => {
    const batch = await create();
    const work = await mongo.db.collection('writing_batch_jobs').findOne({ batchId: batch.batchId });
    const job = { workId: String(work!._id), attempt: 1, phase: 'stage' as const };
    await process(job);
    staleCommit = true;
    await process({ ...job, phase: 'commit' });
    expect(await service.get(batch.batchId)).toMatchObject({ status: 'failed', groups: [{ articles: [{ canRetry: false }] }] });
    await service['recover']();
    expect(queued.filter(({ data }) => data.phase === 'commit')).toHaveLength(1);
  });

  it('recovers the next paid section after a crash between commit and enqueue', async () => {
    const batch = await create();
    const jobs = mongo.db.collection<{ _id: string; [key: string]: unknown }>('writing_batch_jobs');
    const first = (await jobs.findOne({ batchId: batch.batchId }))!;
    await jobs.updateOne({ _id: first._id }, { $set: { mode: 'live', status: 'completed', sectionOrder: 0, versionId: 73 } });
    await jobs.insertOne({ ...first, _id: 'paid-next', mode: 'live', status: 'waiting', sectionOrder: 1, sectionId: 'next-section' });
    await service['recover']();
    expect(await jobs.findOne({ _id: 'paid-next' })).toMatchObject({ status: 'queued', expectedVersionId: 73 });
    expect(queued.some(({ data }) => data.workId === 'paid-next' && data.phase === 'stage')).toBe(true);
  });
});

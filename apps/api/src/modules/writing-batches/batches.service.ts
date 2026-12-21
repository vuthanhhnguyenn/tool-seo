import {
  BadRequestException,
  UnprocessableEntityException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  OnApplicationShutdown,
  OnModuleInit,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  TopicSnapshotSchema,
  WritingBatchCreateSchema,
  WritingBatchPreviewSchema,
  WritingBatchRetrySchema,
  WritingBatchSelectionSchema,
  type WritingBatchPreview,
  type WritingBatchSelection,
  type WritingBatchTone,
  type TopicSnapshot,
} from '@seo/shared';
import { BudgetService } from './budget.service';
import { chargeBatchUsage, readBatchPricing, type BatchPrice } from './batch-pricing';
import { requestLiveStage } from './live-writer-stage';
import type { Queue } from 'bullmq';
import { createHash, randomUUID } from 'node:crypto';
import type Redis from 'ioredis';
import type { Collection, Db } from 'mongodb';
import { ENV, type Env } from '../../core/config/env';
import { MONGO } from '../../core/db/mongo.module';
import { REDIS } from '../../core/redis/redis.module';
import { WRITING_BATCH_QUEUE, type WritingBatchQueueData } from '../../core/jobs/queues';

const BATCHES = 'writing_batches';
const WORK = 'writing_batch_jobs';
const PREPARATIONS = 'writing_batch_preparations';
const MAX_ATTEMPTS = 2;
// Keep in sync with MAX_OUTLINE_SECTIONS in Writer's topic_prepare_service.py.
const MAX_OUTLINE_SECTIONS = 12;
const LEASE_MS = 30_000;
const UNVERIFIED_OUTLINE = 'Kết quả tạo dàn ý chưa xác minh, cần đối soát.';
const LIVE_LEASE_MS = 160_000;
const LIVE_REQUEST_MS = 140_000;
const SLOT_RETRY_MS = 1_000;
const MOCK_USAGE = { mode: 'mock', inputTokens: 0, outputTokens: 0, cost: 0, currency: 'USD' } as const;

type BatchMode = 'mock' | 'live';
type WorkStatus = 'preparing' | 'waiting' | 'queued' | 'running' | 'committing' | 'completed' | 'failed' | 'cancelled';
type BatchStatus = 'preparing' | 'queued' | 'running' | 'completed' | 'partial' | 'failed' | 'cancelled';
type WorkDoc = {
  _id: string;
  batchId: string;
  groupId: string;
  snapshotId: string;
  articleId: number;
  tone: WritingBatchTone;
  sectionId: string;
  sectionOrder?: number;
  expectedVersionId: number | null;
  mode?: BatchMode;
  status: WorkStatus;
  attempt: number;
  leaseToken: string | null;
  leaseUntil: Date | null;
  outputId?: string;
  versionId?: number;
  callId?: string;
  dispatchAuthorizedAt?: Date;
  usage?: Record<string, unknown>;
  actualCost?: number;
  billingPending?: boolean;
  reconciliationRequired?: boolean;
  retryDisabled?: boolean;
  slotWaits?: number;
  reason?: string;
  createdAt: string;
  updatedAt: string;
};
type BatchGroup = {
  groupId: string;
  snapshotId: string;
  snapshotDigest?: string;
  keyword: string;
  articles: { articleId: number; tone: WritingBatchTone; workId: string; workIds?: string[] }[];
};
type BatchDoc = {
  _id: string;
  owner: string;
  requestId: string;
  requestHash: string;
  selection: WritingBatchSelection;
  mode?: BatchMode;
  estimateVersion?: string;
  estimatedCost?: number;
  costCap?: number;
  priceVersion?: string;
  snapshotDigests?: Record<string, string>;
  status: BatchStatus;
  groups: BatchGroup[];
  cancelRequested: boolean;
  stopReason?: string;
  createdAt: string;
  updatedAt: string;
};
type PreparationDoc = {
  _id: string;
  batchId: string;
  topicIndex: number;
  topicId: string;
  keyword: string;
  notes: string;
  status: 'queued' | 'running' | 'prepared' | 'needs_review' | 'failed' | 'cancelled';
  attempt: number;
  leaseToken: string | null;
  leaseUntil: Date | null;
  callId: string;
  dispatchedAt?: Date;
  snapshot?: TopicSnapshot;
  outputId?: string;
  usage?: Record<string, unknown>;
  reason?: string;
  reconciliationRequired?: boolean;
  createdAt: string;
  updatedAt: string;
};

type BudgetPort = {
  configureBatch(batchId: string, costCapUsd: number, priceKnown: boolean, priceVersion: string | null): Promise<boolean>;
  reserve(batchId: string, callId: string, maxCostUsd: number, metadata?: Record<string, unknown>): Promise<{
    status: 'reserved' | 'existing' | 'denied';
    reason?: 'slots' | 'budget' | 'unavailable';
  }>;
  settle(callId: string, actualCostUsd: number, usage?: Record<string, unknown>): Promise<boolean>;
  release(callId: string): Promise<boolean>;
  markUncertain(callId: string): Promise<boolean>;
  summary(batchId: string): Promise<{
    costCap: number; reservedCost: number; actualCost: number; unresolvedCalls?: number; currency: 'USD';
  }>;
};

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const row = value as Record<string, unknown>;
    return `{${Object.keys(row).sort().map((key) => `${JSON.stringify(key)}:${stableJson(row[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

function snapshotDigestValue(value: unknown): unknown {
  const volatile = new Set([
    'snapshotId', 'snapshot_id', 'digest', 'voice', 'outlineVersionId', 'outline_version_id',
    'articleId', 'article_id', 'versionId', 'version_id', 'createdAt', 'created_at',
    'updatedAt', 'updated_at', 'capturedAt', 'captured_at', 'fetchedAt', 'fetched_at',
    'generatedAt', 'generated_at', 'runAt', 'run_at',
  ]);
  if (Array.isArray(value)) return value.map(snapshotDigestValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !volatile.has(key))
      .map(([key, item]) => [key, snapshotDigestValue(item)]));
  }
  return value;
}

function slugify(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'mock-topic';
}

/** Batches made before the full mock outline keep their one-section snapshot; new ones get the full one. */
function mockSnapshotFor(keyword: string, existingSnapshotId?: string): TopicSnapshot {
  const compact = buildMockTopicSnapshot(keyword);
  return !existingSnapshotId || compact.snapshotId !== existingSnapshotId
    ? buildMockTopicSnapshot(keyword, true)
    : compact;
}

export function buildMockTopicSnapshot(keyword: string, full = false): TopicSnapshot {
  const heading = `Tổng quan về ${keyword}`;
  const angle = `Mục mô phỏng để kiểm thử quy trình viết cho chủ đề ${keyword}.`;
  const titles = [
    `${keyword}: hướng dẫn cơ bản`,
    `Cách chọn ${keyword} phù hợp`,
    `${keyword} và những điều cần biết`,
  ] as const;
  const sectionId = `sec_${sha256(JSON.stringify([2, heading, angle, 0])).slice(0, 16)}`;
  const section = {
    sectionId,
    heading,
    level: 2 as const,
    angle,
    mustCover: [`Giới thiệu ${keyword}`],
    evidenceIds: [],
    targets: [],
    targetWords: 120,
  };
  const outlineSection = {
    heading,
    level: 2 as const,
    angle,
    mustCover: section.mustCover,
    secondary: [],
    terms: [],
    needsData: [],
    sourceIds: [],
    targetWords: 120,
  };
  const headings = ['Là gì và dùng khi nào', 'So sánh các loại', 'Cách chọn', 'Lưu ý khi đặt hàng'];
  const sections = full ? headings.map((heading, index) => ({
    ...section, heading, sectionId: 'sec_' + sha256(JSON.stringify([2, heading, angle, index])).slice(0, 16),
  })) : [section];
  const faq = full ? ['Khi nào nên chọn loại này?', 'Cần chuẩn bị gì trước khi đặt hàng?'] : [];
  const base = TopicSnapshotSchema.parse({
    snapshotId: `snap_${'0'.repeat(32)}`,
    digest: '0'.repeat(64),
    outlineVersionId: null,
    focusKeyword: keyword,
    secondaryKeywords: [],
    questions: [],
    intent: 'informational',
    intents: ['informational'],
    intentLayout: 'blocks',
    pageType: 'blog',
    reader: '',
    articleGoal: 'Bản mô phỏng để kiểm thử; không phải nội dung AI đã xác minh.',
    decision: '',
    titles,
    chosenTitle: 0,
    title: titles[0],
    h1: titles[0],
    metaDescription: `Bản mô phỏng cho chủ đề ${keyword}.`,
    slug: slugify(keyword),
    faq,
    conclusion: angle,
    limits: { targetWords: 120 * sections.length },
    sourceUrl: null,
    sourceSnapshot: null,
    outline: {
      titles,
      h1: titles[0],
      meta: `Bản mô phỏng cho chủ đề ${keyword}.`,
      slug: slugify(keyword),
      focusKeyword: keyword,
      sections: sections.map(item => ({ ...outlineSection, heading: item.heading })),
      faq,
      reader: '',
      articleGoal: 'Bản mô phỏng để kiểm thử; không phải nội dung AI đã xác minh.',
      entities: [],
    },
    brief: {
      intent: 'informational',
      intents: ['informational'],
      intentLayout: 'blocks',
      pageType: 'blog',
      requiredIdeas: [],
      paa: [],
      secondaryKeywords: [],
      competitorWordCounts: [],
      usedFocusKeywords: [],
      lockedHeadings: [],
      hasContactChannel: false,
      keywordSet: { longTail: [], lsi: [], semantic: [] },
      competitorHeadings: [],
      facts: '',
      references: [],
    },
    sections,
    evidence: [],
  });
  const digest = sha256(stableJson(snapshotDigestValue(base)));
  return TopicSnapshotSchema.parse({ ...base, snapshotId: `snap_${digest.slice(0, 32)}`, digest });
}

@Injectable()
export class BatchesService implements OnModuleInit, OnApplicationShutdown {
  private readonly batches: Collection<BatchDoc>;
  private readonly work: Collection<WorkDoc>;
  private readonly preparations: Collection<PreparationDoc>;
  private recoveryTimer?: NodeJS.Timeout;
  private redisReadyCheck?: Promise<boolean>;

  constructor(
    @Inject(MONGO) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(ENV) private readonly env: Env,
    @Inject(WRITING_BATCH_QUEUE) private readonly queue: Queue,
    @Optional() @Inject(BudgetService) private readonly budget?: BudgetPort,
  ) {
    this.batches = db.collection<BatchDoc>(BATCHES);
    this.work = db.collection<WorkDoc>(WORK);
    this.preparations = db.collection<PreparationDoc>(PREPARATIONS);
  }

  async onModuleInit(): Promise<void> {
    await Promise.all([
      this.batches.createIndex({ owner: 1, requestId: 1 }, { unique: true }),
      this.work.createIndex({ batchId: 1, articleId: 1, sectionId: 1 }, { unique: true }),
      this.work.createIndex({ status: 1, leaseUntil: 1 }),
      this.preparations.createIndex({ batchId: 1, topicIndex: 1 }, { unique: true }),
      this.preparations.createIndex({ status: 1, leaseUntil: 1 }),
    ]);
    try {
      await this.work.dropIndex('batchId_1_articleId_1');
    } catch (error) {
      if ((error as { code?: number })?.code !== 27) throw error;
    }
    this.recoveryTimer = setInterval(() => void this.recover().catch(() => undefined), 10_000);
    this.recoveryTimer.unref();
    void this.recover().catch(() => undefined);
  }

  onApplicationShutdown(): void {
    clearInterval(this.recoveryTimer);
  }

  async capabilities() {
    const mockEnabled = this.env.WRITING_BATCH_MOCK_ENABLED;
    const liveEnabled = this.env.WRITING_BATCH_LIVE_ENABLED;
    const price = readBatchPricing(this.env.WRITING_BATCH_PRICING_JSON);
    const redisReady = mockEnabled || liveEnabled ? await this.redisReadyWithinDeadline() : false;
    const writer = mockEnabled || liveEnabled
      ? await Promise.allSettled([this.writerRequest('/internal/writing/jobs/health', 'GET')]).then(([result]) => result)
      : { status: 'rejected' as const, reason: new Error('Writing disabled') };
    const health = writer.status === 'fulfilled' ? writer.value : null;
    const mockReady = health?.mode === 'mock' && health.ready === true;
    const canRun = mockEnabled && redisReady && mockReady;
    const liveReady = Boolean(
      liveEnabled && redisReady && this.budget && price
      && health?.liveReady === true
      && health.liveProvider === price.provider
      && health.liveModel === price.model,
    );
    const liveReason = liveReady ? null
      : !liveEnabled ? 'Live batch đang tắt trên máy chủ.'
        : !price ? 'Bảng giá live chưa hợp lệ hoặc chưa có hiệu lực.'
          : !this.budget ? 'Chưa nối dịch vụ ngân sách live.'
            : !redisReady ? 'Redis chưa sẵn sàng.'
              : health?.liveReady !== true ? 'Writer live chưa sẵn sàng.'
                : 'Provider hoặc model của Writer không khớp bảng giá.';
    return {
      mode: 'mock' as const,
      maxTopics: this.maxTopics,
      canRun,
      reason: canRun ? null : !mockEnabled ? 'Mock batch đang tắt trên máy chủ.' : 'Cần chạy Redis và Writer mock worker trước khi tạo lượt.',
      live: { canRun: liveReady, reason: liveReason },
    };
  }

  private get maxTopics(): number {
    return this.env.WRITING_BATCH_MAX_TOPICS ?? 10;
  }

  private checkTopicLimit(selection: WritingBatchSelection): void {
    if (selection.topics.length > this.maxTopics) {
      throw new UnprocessableEntityException("Tối đa " + this.maxTopics + " chủ đề mỗi lượt");
    }
  }

  async preview(input: unknown): Promise<WritingBatchPreview> {
    const parsed = WritingBatchSelectionSchema.safeParse(input);
    if (!parsed.success) throw this.badRequest(parsed.error);
    const selection = parsed.data;
    this.checkTopicLimit(selection);
    const ready = await this.capabilities();
    const clusterTopics = selection.topics.filter((topic) => topic.clusterId !== undefined).length;
    const counts = {
      topicCount: selection.topics.length,
      articleCount: selection.topics.length * selection.voices.length,
      sources: {
        clusterTopics,
        keywordTopics: selection.topics.length - clusterTopics,
        externalLookups: 0 as const,
      },
    };
    if (selection.mode === 'live') {
      const plan = await this.livePlan(selection);
      const callCount = this.liveCallCount(selection, plan.snapshots, plan.pendingTopics.length);
      const estimatedCost = plan.price
        ? Math.round(plan.price.maxCallCost * 1_000_000) * callCount / 1_000_000
        : 0;
      const costCap = plan.price ? Math.min(estimatedCost, plan.price.maxBatchCost) : 0;
      const estimateVersion = this.liveEstimateVersion(selection, plan.price, plan.snapshotDigests);
      const canRun = Boolean(
        ready.live?.canRun && plan.price && !plan.reason
        && estimatedCost > 0 && estimatedCost <= plan.price.maxBatchCost,
      );
      const reason = plan.reason ?? (!plan.price ? ready.live?.reason ?? 'Bảng giá live chưa sẵn sàng.'
        : estimatedCost > plan.price.maxBatchCost ? 'Dự toán vượt trần chi phí cho một lượt.'
          : estimatedCost <= 0 ? 'Bảng giá tạo ra trần chi phí bằng 0.'
            : ready.live?.reason ?? 'Live batch sẵn sàng.');
      return WritingBatchPreviewSchema.parse({
        estimateVersion,
        mode: 'live',
        ...counts,
        estimatedCost,
        currency: 'USD',
        costCap,
        cost: plan.price ? `${estimatedCost.toFixed(6)} USD worst case` : 'Unavailable',
        source: plan.price ? `${plan.price.provider} / ${plan.price.model}; ${callCount} worst-case calls` : 'Live pricing unavailable',
        priceStatus: plan.price ? 'known' : 'unavailable',
        canRun,
        reason,
      });
    }
    return WritingBatchPreviewSchema.parse({
      estimateVersion: this.mockEstimateVersion(selection),
      mode: 'mock',
      ...counts,
      estimatedCost: 0,
      currency: 'USD',
      costCap: 0,
      cost: '0 USD (mock)',
      source: 'Mock-only; không tra nguồn ngoài và không gọi LLM',
      priceStatus: 'disabled',
      canRun: ready.canRun,
      reason: ready.reason ?? 'Chi phí thật và gọi AI đang tắt.',
    });
  }

  private mockEstimateVersion(selection: WritingBatchSelection): string {
    const { mode: _mode, ...legacySelection } = selection;
    return sha256(`writing-batch-preview-v1\n${JSON.stringify(legacySelection)}`);
  }

  private liveEstimateVersion(
    selection: WritingBatchSelection,
    price: BatchPrice | null,
    snapshotDigests: Record<string, string>,
  ): string {
    return sha256(`writing-batch-preview-live-v1\n${stableJson({
      selection,
      snapshotDigests,
      priceVersion: price?.version ?? null,
    })}`);
  }

  private async livePlan(selection: WritingBatchSelection): Promise<{
    price: BatchPrice | null;
    snapshots: TopicSnapshot[];
    snapshotDigests: Record<string, string>;
    pendingTopics: number[];
    reason?: string;
  }> {
    const price = readBatchPricing(this.env.WRITING_BATCH_PRICING_JSON);
    const snapshots: TopicSnapshot[] = [];
    const snapshotDigests: Record<string, string> = {};
    const pendingTopics: number[] = [];
    if (!price) return { price, snapshots, snapshotDigests, pendingTopics, reason: 'Bảng giá live chưa hợp lệ hoặc chưa có hiệu lực.' };
    try {
      for (const [topicIndex, topic] of selection.topics.entries()) {
        if (!topic.snapshotId) {
          pendingTopics.push(topicIndex);
          continue;
        }
        const response = await this.writerRequest(
          `/internal/writing/jobs/snapshots/${encodeURIComponent(topic.snapshotId)}`,
          'GET',
          undefined,
          undefined,
          5_000,
        );
        const parsed = TopicSnapshotSchema.safeParse(response.snapshot ?? response);
        if (!parsed.success) throw new Error('Writer trả snapshot không hợp lệ.');
        const snapshot = parsed.data;
        if (snapshot.snapshotId !== topic.snapshotId
          || snapshot.focusKeyword.trim().toLocaleLowerCase('vi-VN') !== topic.keyword.trim().toLocaleLowerCase('vi-VN')) {
          throw new Error('Snapshot phải thuộc đúng từ khóa đã chọn.');
        }
        if (snapshot.sections.length > MAX_OUTLINE_SECTIONS) {
          throw new Error(`Saved outline exceeds the ${MAX_OUTLINE_SECTIONS}-section live budget.`);
        }
        snapshots.push(snapshot);
        snapshotDigests[topic.snapshotId] = snapshot.digest;
      }
    } catch (error) {
        return {
        price,
        snapshots,
        snapshotDigests,
          pendingTopics,
        reason: error instanceof Error ? error.message : 'Không lấy được snapshot Writer.',
      };
    }
    return { price, snapshots, snapshotDigests, pendingTopics };
  }

  private liveCallCount(selection: WritingBatchSelection, snapshots: TopicSnapshot[], pending: number): number {
    const snapshotCalls = snapshots.reduce((sum, snapshot) =>
      sum + selection.voices.length * (1 + snapshot.sections.length + (snapshot.faq.length ? 1 : 0) + 1), 0);
    // Reserve for the maximum sections plus intro, FAQ and refine per voice.
    return pending + snapshotCalls + pending * selection.voices.length * (MAX_OUTLINE_SECTIONS + 3);
  }

  async create(owner: string, input: unknown) {
    const parsed = WritingBatchCreateSchema.safeParse(input);
    if (!parsed.success) throw this.badRequest(parsed.error);
    const { requestId, confirmation, ...rawSelection } = parsed.data;
    const selection = WritingBatchSelectionSchema.parse(rawSelection);
    const { mode: _mode, ...legacySelection } = selection;
    const requestHash = selection.mode === 'mock'
      ? sha256(JSON.stringify(legacySelection))
      : sha256(stableJson({ selection, estimateVersion: confirmation.estimateVersion, costCap: confirmation.costCap }));
    const existing = await this.batches.findOne({ owner, requestId });
    if (existing && existing.requestHash !== requestHash) {
      throw new ConflictException('requestId đã được dùng cho nội dung khác.');
    }
    if (existing && existing.status !== 'preparing') {
      const detail = await this.get(existing._id, owner);
      return {
        batchId: existing._id,
        mode: this.batchMode(existing),
        status: detail.status,
        ...('budget' in detail ? { budget: detail.budget } : {}),
      };
    }
    if (!existing) this.checkTopicLimit(selection);
    const capability = await this.capabilities();
    const live = selection.mode === 'live' ? await this.livePlan(selection) : null;
    const estimateVersion = live
      ? this.liveEstimateVersion(selection, live.price, live.snapshotDigests)
      : this.mockEstimateVersion(selection);
    if (confirmation.estimateVersion !== estimateVersion) {
      throw new ConflictException('Dự toán đã thay đổi; hãy tính lại trước khi xác nhận.');
    }
    let estimatedCost = 0;
    let costCap = 0;
    let priceVersion: string | undefined;
    if (live) {
      if (!live.price || live.reason || !capability.live?.canRun || !this.budget) {
        throw new ServiceUnavailableException(live.reason ?? capability.live?.reason ?? 'Live batch chưa sẵn sàng.');
      }
      const calls = this.liveCallCount(selection, live.snapshots, live.pendingTopics.length);
      estimatedCost = Math.round(live.price.maxCallCost * 1_000_000) * calls / 1_000_000;
      costCap = Math.min(estimatedCost, live.price.maxBatchCost);
      if (estimatedCost <= 0 || estimatedCost > live.price.maxBatchCost) {
        throw new ConflictException('Dự toán live vượt trần chi phí hoặc bằng 0.');
      }
      if (confirmation.costCap !== costCap) {
        throw new ConflictException('Trần chi phí đã thay đổi; hãy tính lại trước khi xác nhận.');
      }
      priceVersion = live.price.version;
    } else {
      if (!capability.canRun) throw new ServiceUnavailableException(capability.reason);
      if (confirmation.costCap !== 0) throw new ConflictException('Mock không có chi phí.');
    }

    const batchId = existing?._id ?? `wb_${randomUUID().replace(/-/g, '')}`;
    const stamp = new Date().toISOString();
    if (!existing) {
      await this.batches.updateOne(
        { owner, requestId },
        {
          $setOnInsert: {
            _id: batchId,
            owner,
            requestId,
            requestHash,
            selection,
            mode: selection.mode,
            estimateVersion,
            estimatedCost,
            costCap,
            ...(priceVersion ? { priceVersion } : {}),
            ...(live ? { snapshotDigests: live.snapshotDigests } : {}),
            status: 'preparing',
            groups: [],
            cancelRequested: false,
            createdAt: stamp,
            updatedAt: stamp,
          },
        },
        { upsert: true },
      );
    }
    const batch = existing ?? await this.batches.findOne({ owner, requestId });
    if (!batch) throw new ServiceUnavailableException('Không lưu được lượt viết.');
    if (batch.requestHash !== requestHash) {
      throw new ConflictException('requestId đã được dùng cho nội dung khác.');
    }
    const mode = this.batchMode(batch);
    if (mode === 'live') {
      const configured = await this.budget!.configureBatch(batch._id, costCap, true, priceVersion!);
      if (!configured) throw new ConflictException('Bản ghi ngân sách không khớp dự toán đã xác nhận.');
    }
    if (batch.status === 'preparing' && mode === 'live' && live?.pendingTopics.length) {
      const existingPreparations = await this.preparations.find({ batchId: batch._id }).toArray();
      await this.ensurePreparationRecords(batch, live.pendingTopics);
      if (existingPreparations.some((record) => ['needs_review', 'failed'].includes(record.status))) {
        await this.batches.updateOne({ _id: batch._id }, { $set: { status: 'failed', stopReason: 'Tạo dàn ý cần người duyệt hoặc đã thất bại.' } });
      } else {
        await this.enqueuePreparations(batch._id);
      }
    } else if (batch.status === 'preparing') await this.initializeBatch(batch, live?.snapshots);
    await this.enqueuePending(batch._id);
    const detail = await this.get(batch._id, owner);
    return {
      batchId: batch._id,
      mode: this.batchMode(batch),
      status: detail.status,
      ...('budget' in detail ? { budget: detail.budget } : {}),
    };
  }

  async get(batchId: string, owner: string, includeApproval = false) {
    const batch = await this.batches.findOne({ _id: batchId, owner });
    if (!batch) throw new NotFoundException('Không có lượt viết này.');
    const work = await this.work.find({ batchId }).toArray();
    const preparations = await this.preparations.find({ batchId }).toArray();
    const byId = new Map(work.map((item) => [item._id, item]));
    const mode = this.batchMode(batch);
    const derivedStatus = this.batchStatus(work, batch.cancelRequested ? 'cancelled' : batch.status);
    const preparingOutlines = preparations.some((item) => ['queued', 'running'].includes(item.status));
    const status = preparingOutlines ? 'preparing' : derivedStatus === 'preparing' ? 'queued' : derivedStatus;
    const dispatchInFlight = work.some((item) => item.status === 'running' && item.dispatchAuthorizedAt)
      || preparations.some((item) => item.status === 'running' && item.dispatchedAt);
    const budget = mode === 'live' && this.budget ? await this.budget.summary(batchId) : undefined;
    return {
      batchId,
      mode,
      status,
      reason: batch.stopReason ?? (batch.cancelRequested && dispatchInFlight
        ? 'Đã yêu cầu hủy; tác vụ đã gửi vẫn có thể hoàn tất và phát sinh chi phí.'
        : preparations.find((item) => item.reason)?.reason ?? work.find((item) => item.reason)?.reason ?? null),
      canCancel: !batch.cancelRequested && (preparations.some((item) => ['queued', 'running'].includes(item.status))
        || work.some((item) => ['preparing', 'waiting', 'queued', 'running'].includes(item.status))),
      ...(budget ? { budget } : {}),
      groups: await Promise.all(batch.groups.map(async (group) => ({
        groupId: group.groupId,
        keyword: group.keyword,
        approvedArticleId: includeApproval && group.articles.some(({ workId }) => byId.get(workId)?.status === 'completed')
          ? await this.readApprovedArticle(group)
          : null,
        articles: group.articles.map((article) => {
          const items = (article.workIds ?? [article.workId])
            .map((workId) => byId.get(workId))
            .filter((item): item is WorkDoc => Boolean(item))
            .sort((left, right) => (left.sectionOrder ?? 0) - (right.sectionOrder ?? 0));
          const legacyItem = items.length === 0 ? byId.get(article.workId) : undefined;
          const articleItems = legacyItem ? [legacyItem] : items;
          const failed = articleItems.find((item) => item.status === 'failed');
          const reason = articleItems.find((item) => item.reason)?.reason;
          const articleStatus = this.articleStatusForRows(articleItems);
          const completedSections = articleItems.filter((item) => item.status === 'completed').length;
          return {
            articleId: article.articleId,
            tone: article.tone,
            status: articleStatus,
            completedSections,
            totalSections: articleItems.length || 1,
            ...(reason ? { reason } : {}),
            openUrl: `/writing/${article.articleId}`,
            canRetry: (mode === 'mock' ? this.env.WRITING_BATCH_MOCK_ENABLED : this.env.WRITING_BATCH_LIVE_ENABLED)
              && failed?.status === 'failed'
              && !failed.reconciliationRequired
              && !failed.retryDisabled
              && failed.attempt < MAX_ATTEMPTS,
          };
        }),
      }))),
    };
  }

  async list(owner: string, limit = 10, offset = 0, query?: string) {
    const search = query?.trim();
    const filter: Record<string, unknown> = { owner };
    if (search) filter['groups.keyword'] = { $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    const [batches, total, hasActive] = await Promise.all([
      this.batches.find(filter).sort({ createdAt: -1 }).skip(offset).limit(limit).toArray(),
      this.batches.countDocuments(filter),
      this.batches.countDocuments({ owner, status: { $in: ['preparing', 'queued', 'running'] } }),
    ]);
    return {
      batches: await Promise.all(batches.map((batch) => this.get(batch._id, owner))),
      total,
      limit,
      offset,
      hasActive: hasActive > 0,
    };
  }

  async cancel(batchId: string, owner: string) {
    const batch = await this.requireBatch(batchId, owner);
    await this.batches.updateOne(
      { _id: batch._id, status: 'preparing' },
      { $set: { status: 'cancelled', cancelRequested: true, updatedAt: new Date().toISOString() } },
    );
    await this.batches.updateOne(
      { _id: batch._id, status: { $ne: 'preparing' } },
      { $set: { cancelRequested: true, updatedAt: new Date().toISOString() } },
    );
    await this.work.updateMany(
      { batchId, status: { $in: ['preparing', 'waiting', 'queued'] } },
      { $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
    );
    await this.work.updateMany(
      { batchId, status: 'running', dispatchAuthorizedAt: { $exists: false } },
      { $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
    );
    await this.preparations.updateMany(
      { batchId, status: 'queued' },
      { $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
    );
    await this.preparations.updateMany(
      { batchId, status: 'running', dispatchedAt: { $exists: false } },
      { $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
    );
    await this.refreshBatchStatus(batchId);
    return this.get(batchId, owner);
  }

  async retry(batchId: string, owner: string, input: unknown) {
    const parsed = WritingBatchRetrySchema.safeParse(input);
    if (!parsed.success) throw this.badRequest(parsed.error);
    const batch = await this.requireBatch(batchId, owner);
    const mode = this.batchMode(batch);
    if (mode === 'mock' ? !this.env.WRITING_BATCH_MOCK_ENABLED : !this.env.WRITING_BATCH_LIVE_ENABLED) {
      throw new ServiceUnavailableException(`${mode === 'mock' ? 'Mock' : 'Live'} batch đang tắt trên máy chủ.`);
    }
    if (batch.stopReason) throw new ConflictException('Lượt này đã dừng; không thể thử lại.');
    const articleIds = [...new Set(parsed.data.articleIds)];
    const allRows = await this.work.find({ batchId, articleId: { $in: articleIds } }).toArray();
    const rows = articleIds.map((articleId) => allRows.find((row) => row.articleId === articleId && row.status === 'failed'));
    if (rows.some((row) => !row || row.attempt >= MAX_ATTEMPTS || row.reconciliationRequired || row.retryDisabled)
      || articleIds.some((articleId) => allRows.some((row) => row.articleId === articleId && ['running', 'committing'].includes(row.status)))) {
      throw new ConflictException('Chỉ có thể thử lại bản lỗi còn lượt và chưa cần đối soát.');
    }
    const now = new Date().toISOString();
    for (const row of rows as WorkDoc[]) {
      const updated = await this.work.updateOne(
        { _id: row._id, status: 'failed', attempt: row.attempt },
        { $set: {
          status: 'queued', leaseToken: null, leaseUntil: null, reason: undefined,
          retryDisabled: false, updatedAt: now,
        }, $unset: {
          callId: '', dispatchAuthorizedAt: '', actualCost: '', usage: '', outputId: '',
          reconciliationRequired: '', versionId: '',
        }, $inc: { attempt: 1 } },
      );
      if (updated.modifiedCount !== 1) throw new ConflictException('Bản đã thay đổi; hãy tải lại.');
    }
    await this.batches.updateOne(
      { _id: batchId },
      { $set: { status: 'queued', cancelRequested: false, updatedAt: now }, $unset: { stopReason: '' } },
    );
    await this.enqueuePending(batchId);
    return this.get(batchId, owner);
  }

  async processQueueJob(data: WritingBatchQueueData) {
    const preparation = await this.preparations.findOne({ _id: data.workId, attempt: data.attempt });
    if (preparation) return this.processPreparation(preparation);
    return data.phase === 'commit' ? this.commitAccepted(data) : this.processSection(data);
  }

  private async enqueuePreparations(batchId: string): Promise<void> {
    const rows = await this.preparations.find({ batchId, status: 'queued' }).toArray();
    for (const row of rows) {
      const jobId = `${row._id}-a${row.attempt}-prepare`;
      if (await this.queue.getJob(jobId)) continue;
      await this.queue.add('prepare-topic', { workId: row._id, attempt: row.attempt, phase: 'stage' } satisfies WritingBatchQueueData, {
        jobId, removeOnComplete: true, removeOnFail: { age: 3600 },
      });
    }
  }

  private async ensurePreparationRecords(batch: BatchDoc, topicIndexes: number[]): Promise<void> {
    const stamp = new Date().toISOString();
    for (const topicIndex of topicIndexes) {
      const topic = batch.selection.topics[topicIndex];
      if (!topic || topic.snapshotId) continue;
      const prepId = `wbp_${sha256(`${batch._id}\n${topicIndex}\n${topic.keyword}`).slice(0, 32)}`;
      await this.preparations.updateOne({ _id: prepId }, { $setOnInsert: {
        _id: prepId, batchId: batch._id, topicIndex,
        topicId: `topic_${sha256(`${batch._id}\n${topicIndex}`).slice(0, 24)}`,
        keyword: topic.keyword, notes: topic.notes, status: 'queued', attempt: 1,
        leaseToken: null, leaseUntil: null,
        callId: `wbp_call_${sha256(`${prepId}\n1`).slice(0, 24)}`,
        createdAt: stamp, updatedAt: stamp,
      } }, { upsert: true });
    }
  }

  private async processPreparation(row: PreparationDoc) {
    const batch = await this.batches.findOne({ _id: row.batchId });
    const price = readBatchPricing(this.env.WRITING_BATCH_PRICING_JSON);
    if (!batch || batch.cancelRequested || batch.status === 'cancelled') return { ignored: true };
    if (!price || price.version !== batch.priceVersion || !this.budget || !this.env.WRITING_BATCH_LIVE_ENABLED) return { disabled: true };
    const leaseToken = randomUUID();
    const claimed = await this.preparations.findOneAndUpdate(
      { _id: row._id, attempt: row.attempt, status: 'queued' },
      { $set: { status: 'running', leaseToken, leaseUntil: new Date(Date.now() + LIVE_LEASE_MS), updatedAt: new Date().toISOString() } },
      { returnDocument: 'after' },
    );
    if (!claimed) return { ignored: true };
    const reserved = await this.budget.reserve(batch._id, claimed.callId, price.maxCallCost, {
      priceVersion: price.version, provider: price.provider, model: price.model,
      batchId: batch._id, topicId: claimed.topicId, jobId: claimed._id, attempt: claimed.attempt, task: 'outline',
    });
    if (reserved.status !== 'reserved') {
      if (reserved.reason === 'slots') {
        await this.preparations.updateOne({ _id: claimed._id, status: 'running', leaseToken }, { $set: { status: 'queued', leaseToken: null, leaseUntil: null } });
        await this.queue.add('prepare-topic', { workId: claimed._id, attempt: claimed.attempt, phase: 'stage' } satisfies WritingBatchQueueData, {
          jobId: `${claimed._id}-a${claimed.attempt}-prepare-retry-${Date.now()}`, delay: SLOT_RETRY_MS, removeOnComplete: true,
        });
        return { status: 'waiting', reason: 'slots' };
      }
      await this.preparations.updateOne({ _id: claimed._id, status: 'running', leaseToken }, { $set: { status: 'failed', reason: 'Không thể giữ ngân sách cho bước tạo dàn ý.', updatedAt: new Date().toISOString() } });
      await this.batches.updateOne({ _id: batch._id }, { $set: { status: 'failed', stopReason: 'Không thể giữ ngân sách cho bước tạo dàn ý.' } });
      return { status: 'failed' };
    }
    const authorized = await this.preparations.updateOne({
      _id: claimed._id, batchId: batch._id, attempt: claimed.attempt, status: 'running', leaseToken,
      leaseUntil: { $gt: new Date() },
    }, { $set: { dispatchedAt: new Date(), updatedAt: new Date().toISOString() } });
    const activeBatch = await this.batches.findOne({ _id: batch._id, status: 'preparing', cancelRequested: false });
    if (authorized.modifiedCount !== 1 || !activeBatch) {
      if (!await this.budget.release(claimed.callId)) await this.budget.markUncertain(claimed.callId);
      await this.preparations.updateOne({ _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken }, {
        $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() },
      });
      return { ignored: true, cancelled: true };
    }
    const payload = {
      jobId: claimed._id, attempt: claimed.attempt, leaseToken, batchId: batch._id,
      topicId: claimed.topicId, keyword: claimed.keyword, notes: claimed.notes,
      grant: { provider: price.provider, model: price.model, inputTokenLimit: price.inputTokenLimit, outputTokenLimit: price.outputTokenLimit },
    };
    let result: Record<string, any>;
    try {
      result = await this.writerRequest('/internal/writing/batches/topics/prepare', 'POST', undefined, payload, LIVE_REQUEST_MS);
    } catch {
      try {
        result = await this.writerRequest(`/internal/writing/batches/topics/attempts/${encodeURIComponent(claimed._id)}/${claimed.attempt}`, 'GET', undefined, undefined, 5_000, { 'x-writing-lease': leaseToken });
      } catch {
        await this.budget.markUncertain(claimed.callId);
        await this.preparations.updateOne({ _id: claimed._id, status: 'running', leaseToken }, { $set: { reconciliationRequired: true, reason: UNVERIFIED_OUTLINE, updatedAt: new Date().toISOString() } });
        await this.batches.updateOne({ _id: batch._id }, { $set: { stopReason: UNVERIFIED_OUTLINE } });
        return { status: 'reconciliation_required' };
      }
    }
    const finalized = await this.finalizePreparation(claimed, price, result);
    if (finalized.status !== 'prepared') return finalized;
    const snapshot = finalized.snapshot;
    const records = await this.preparations.find({ batchId: batch._id }).toArray();
    const selection = batch.selection;
    if (records.some((item) => item.status !== 'prepared')) return { status: 'prepared' };
    if (!await this.startPreparedBatch(batch, records)) return { status: 'prepared' };
    return { status: 'prepared', snapshotId: snapshot.snapshotId };
  }

  private async finalizePreparation(row: PreparationDoc, price: BatchPrice, result: Record<string, any>) {
    const usage = result.usage as Record<string, unknown>;
    let cost: number;
    try { cost = chargeBatchUsage(price, usage); } catch {
      await this.budget!.markUncertain(row.callId);
      await this.batches.updateOne({ _id: row.batchId }, { $set: { status: 'failed', stopReason: 'Không xác minh được usage tạo dàn ý, cần đối soát.' } });
      return { status: 'reconciliation_required' as const };
    }
    if (!await this.budget!.settle(row.callId, cost, usage)) {
      await this.budget!.markUncertain(row.callId);
      await this.batches.updateOne({ _id: row.batchId }, { $set: { status: 'failed', stopReason: 'Không lưu được chi phí tạo dàn ý, cần đối soát.' } });
      return { status: 'reconciliation_required' as const };
    }
    if (cost > price.maxCallCost) await this.pauseBatchForOverrun(row.batchId, 'Outline usage exceeded its reservation.');
    const snapshot = result.status === 'prepared' ? TopicSnapshotSchema.safeParse(result.snapshot) : null;
    if (snapshot?.success && (snapshot.data.focusKeyword.trim().toLocaleLowerCase('vi-VN') !== row.keyword.trim().toLocaleLowerCase('vi-VN')
      || snapshot.data.sections.length > MAX_OUTLINE_SECTIONS)) {
      result = { ...result, status: 'needs_review', reason: `Outline keyword mismatch or more than ${MAX_OUTLINE_SECTIONS} sections.` };
    }
    if (result.status !== 'prepared' || !snapshot?.success || typeof result.outputId !== 'string') {
      const reason = typeof result.reason === 'string' ? result.reason : 'Dàn ý cần người duyệt.';
      const saved = await this.preparations.updateOne({ _id: row._id, status: 'running', attempt: row.attempt, leaseToken: row.leaseToken }, { $set: {
        status: 'needs_review', reason, outputId: result.outputId, usage, updatedAt: new Date().toISOString(),
      }, $unset: { leaseToken: '', leaseUntil: '' } });
      if (saved.modifiedCount !== 1) return { status: 'ignored' as const };
      await this.batches.updateOne({ _id: row.batchId, cancelRequested: false, status: { $ne: 'cancelled' } }, { $set: { status: 'failed', stopReason: reason } });
      await this.preparations.updateMany({ batchId: row.batchId, status: 'queued' }, { $set: { status: 'cancelled', updatedAt: new Date().toISOString() } });
      return { status: 'needs_review' as const, reason };
    }
    const saved = await this.preparations.updateOne({ _id: row._id, status: 'running', attempt: row.attempt, leaseToken: row.leaseToken }, { $set: {
      status: 'prepared', outputId: result.outputId, snapshot: snapshot.data, usage, updatedAt: new Date().toISOString(),
    }, $unset: { leaseToken: '', leaseUntil: '', reconciliationRequired: '', reason: '' } });
    if (saved.modifiedCount !== 1) return { status: 'ignored' as const };
    // A stop set because this outline was unverified no longer holds; keep it while another one still is.
    if (!await this.preparations.countDocuments({ batchId: row.batchId, reconciliationRequired: true })) {
      await this.batches.updateOne(
        { _id: row.batchId, stopReason: UNVERIFIED_OUTLINE },
        { $unset: { stopReason: '' } },
      );
    }
    return { status: 'prepared' as const, snapshot: snapshot.data };
  }

  /** Freezes every topic's outline on the batch and queues its sections; false when one is still missing. */
  private async startPreparedBatch(batch: BatchDoc, records: PreparationDoc[]): Promise<boolean> {
    const plan = await this.livePlan(batch.selection);
    const byIndex = new Map(records.filter((item) => item.status === 'prepared' && item.snapshot).map((item) => [item.topicIndex, item.snapshot!]));
    const snapshots = batch.selection.topics.map((topic, index) => topic.snapshotId
      ? plan.snapshots.find((item) => item.snapshotId === topic.snapshotId)
      : byIndex.get(index)).filter((item): item is TopicSnapshot => Boolean(item));
    if (snapshots.length !== batch.selection.topics.length) return false;
    const snapshotDigests = Object.fromEntries(snapshots.map((item) => [item.snapshotId, item.digest]));
    await this.batches.updateOne({ _id: batch._id, cancelRequested: false }, { $set: { snapshotDigests, updatedAt: new Date().toISOString() } });
    const latest = await this.batches.findOne({ _id: batch._id });
    if (latest && !latest.cancelRequested) {
      await this.initializeBatch(latest, snapshots);
      await this.enqueuePending(batch._id);
    }
    return true;
  }

  private async initializeBatch(batch: BatchDoc, initialSnapshots?: TopicSnapshot[]): Promise<void> {
    const mode = this.batchMode(batch);
    let snapshots = initialSnapshots;
    if (mode === 'live' && !snapshots) {
      const plan = await this.livePlan(batch.selection);
      if (plan.reason) throw new ServiceUnavailableException(plan.reason);
      snapshots = plan.snapshots;
    }
    const groups: BatchGroup[] = [];
    for (const [topicIndex, topic] of batch.selection.topics.entries()) {
      const previousGroup = batch.groups[topicIndex];
      const snapshot = mode === 'mock'
        ? mockSnapshotFor(topic.keyword, previousGroup?.snapshotId)
        : snapshots?.[topicIndex];
      if (!snapshot || (mode === 'live' && batch.snapshotDigests?.[snapshot.snapshotId] !== snapshot.digest)) {
        throw new ConflictException('Snapshot live đã đổi sau khi xác nhận.');
      }
      const createdGroup = await this.writerRequest('/writing/groups', 'POST', batch.owner, mode === 'live'
        ? { batchId: batch._id, snapshotId: snapshot.snapshotId }
        : { batchId: batch._id, snapshot });
      if (typeof createdGroup.id !== 'string' || createdGroup.snapshotId !== snapshot.snapshotId) {
        throw new ServiceUnavailableException(`Writer không xác nhận snapshot ${mode}.`);
      }
      const articles: BatchGroup['articles'] = [];
      for (const tone of batch.selection.voices) {
        const variant = await this.writerRequest(
          `/writing/groups/${encodeURIComponent(createdGroup.id)}/variants`,
          'POST', batch.owner, { voice: tone },
        );
        if (!Number.isSafeInteger(variant.articleId) || variant.articleId <= 0) {
          throw new ServiceUnavailableException(`Writer không tạo được bản ${mode}.`);
        }
        const sections = mode === 'live'
          ? [{ sectionId: 'intro', sectionOrder: 0 }, ...snapshot.sections.map((section, index) => ({
            sectionId: section.sectionId,
            sectionOrder: index + 1,
          })), ...(snapshot.faq.length ? [{ sectionId: 'faq', sectionOrder: snapshot.sections.length + 1 }] : []),
          { sectionId: 'refine', sectionOrder: snapshot.sections.length + (snapshot.faq.length ? 2 : 1) }]
          : snapshot.sections.map(({ sectionId }, sectionOrder) => ({ sectionId, sectionOrder }));
        const workIds = sections.map(({ sectionId }) => mode === 'mock'
          ? `wbw_${sha256(`${batch._id}\n${topic.keyword}\n${tone}\n${sectionId}`).slice(0, 32)}`
          : `wbw_${sha256(`${batch._id}\n${variant.articleId}\n${sectionId}`).slice(0, 32)}`);
        articles.push({
          articleId: variant.articleId,
          tone,
          workId: workIds[0],
          workIds,
        });
      }
      groups.push({
        groupId: createdGroup.id,
        snapshotId: snapshot.snapshotId,
        snapshotDigest: snapshot.digest,
        keyword: topic.keyword,
        articles,
      });
    }

    const stamp = new Date().toISOString();
    await this.batches.updateOne({ _id: batch._id }, { $set: { groups, updatedAt: stamp } });
    for (const group of groups) {
      const snapshot = mode === 'mock'
        ? mockSnapshotFor(group.keyword, group.snapshotId)
        : snapshots!.find((item) => item.snapshotId === group.snapshotId)!;
      for (const article of group.articles) {
        const sections = mode === 'live'
          ? [{ sectionId: 'intro', sectionOrder: 0 }, ...snapshot.sections.map((section, index) => ({
            sectionId: section.sectionId,
            sectionOrder: index + 1,
          })), ...(snapshot.faq.length ? [{ sectionId: 'faq', sectionOrder: snapshot.sections.length + 1 }] : []),
          { sectionId: 'refine', sectionOrder: snapshot.sections.length + (snapshot.faq.length ? 2 : 1) }]
          : snapshot.sections.map(({ sectionId }, sectionOrder) => ({ sectionId, sectionOrder }));
        for (const [index, section] of sections.entries()) {
          const workId = article.workIds?.[index] ?? article.workId;
          await this.work.updateOne(
            { _id: workId },
            {
              $setOnInsert: {
                _id: workId,
                batchId: batch._id,
                groupId: group.groupId,
                snapshotId: group.snapshotId,
                articleId: article.articleId,
                tone: article.tone,
                sectionId: section.sectionId,
                sectionOrder: section.sectionOrder,
                expectedVersionId: null,
                mode,
                status: index > 0 ? 'waiting' : 'preparing',
                attempt: 1,
                leaseToken: null,
                leaseUntil: null,
                createdAt: stamp,
                updatedAt: stamp,
              },
            },
            { upsert: true },
          );
        }
      }
    }
    const activated = await this.batches.updateOne(
      { _id: batch._id, status: 'preparing', cancelRequested: false },
      { $set: { status: 'queued', updatedAt: new Date().toISOString() } },
    );
    if (activated.modifiedCount === 1) {
      await this.work.updateMany(
        { batchId: batch._id, status: 'preparing' },
        { $set: { status: 'queued', updatedAt: new Date().toISOString() } },
      );
    } else {
      const current = await this.batches.findOne({ _id: batch._id });
      const cancelled = !current || current.cancelRequested || current.status === 'cancelled';
      await this.work.updateMany(
        { batchId: batch._id, status: { $in: cancelled ? ['preparing', 'waiting'] : ['preparing'] } },
        { $set: {
          status: cancelled ? 'cancelled' : 'queued',
          updatedAt: new Date().toISOString(),
        } },
      );
    }
  }

  private async enqueuePending(batchId?: string): Promise<void> {
    const rows = await this.work.find({
      ...(batchId ? { batchId } : {}),
      status: 'queued',
    }).toArray();
    for (const row of rows) {
      const batch = await this.batches.findOne({ _id: row.batchId }, { projection: { mode: 1, selection: 1 } });
      if (this.batchMode(batch) === 'live') {
        const predecessor = await this.work.findOne({
          batchId: row.batchId,
          articleId: row.articleId,
          sectionOrder: { $lt: row.sectionOrder ?? 0 },
          status: { $ne: 'completed' },
        });
        if (predecessor) continue;
        if ((row.slotWaits ?? 0) > 0) {
          const delayed = await this.queue.getJob(`${row._id}-a${row.attempt}-slot-${row.slotWaits}`);
          if (delayed) {
            const state = await delayed.getState();
            if (state === 'waiting' || state === 'active' || state === 'delayed') continue;
          }
        }
      }
      await this.enqueueStage(row);
    }
  }

  private async enqueueStage(row: WorkDoc, delay = 0): Promise<void> {
    const data: WritingBatchQueueData = { workId: row._id, attempt: row.attempt, phase: 'stage' };
    await this.queue.add('write-section', data, {
      jobId: delay > 0 ? `${row._id}-a${row.attempt}-slot-${row.slotWaits ?? 0}` : `${row._id}-a${row.attempt}`,
      ...(delay > 0 ? { delay } : {}),
      removeOnComplete: true,
      removeOnFail: { age: 3600 },
    });
  }

  private async processSection(data: WritingBatchQueueData) {
    const queued = await this.work.findOne({ _id: data.workId, attempt: data.attempt, status: 'queued' });
    if (!queued) return { ignored: true };
    const batch = await this.batches.findOne({ _id: queued.batchId });
    if (!batch) return { ignored: true };
    const mode = queued.mode ?? this.batchMode(batch);
    if (mode === 'mock' && !this.env.WRITING_BATCH_MOCK_ENABLED) return { disabled: true };
    if (mode === 'live' && !this.env.WRITING_BATCH_LIVE_ENABLED) return { disabled: true };

    let price: BatchPrice | null = null;
    if (mode === 'live') {
      price = readBatchPricing(this.env.WRITING_BATCH_PRICING_JSON);
      if (!price || price.version !== batch.priceVersion || !this.budget) {
        await this.failQueued(queued, 'Bảng giá hoặc model đã đổi; cần tạo lại lượt xác nhận.', true);
        return { status: 'failed' };
      }
      const health = await this.writerRequest('/internal/writing/jobs/health', 'GET');
      if (health.liveReady !== true || health.liveProvider !== price.provider || health.liveModel !== price.model) {
        await this.failQueued(queued, 'Writer live không khớp bảng giá đã xác nhận.', true);
        return { status: 'failed' };
      }
    }
    const token = randomUUID();
    const callId = mode === 'live'
      ? queued.callId ?? `wbc_${sha256(`${queued._id}\n${queued.attempt}`).slice(0, 32)}`
      : undefined;
    const claimed = await this.work.findOneAndUpdate(
      { _id: data.workId, attempt: data.attempt, status: 'queued' },
      {
        $set: {
          status: 'running',
          mode,
          ...(callId ? { callId } : {}),
          leaseToken: token,
          leaseUntil: new Date(Date.now() + (mode === 'live' ? LIVE_LEASE_MS : LEASE_MS)),
          updatedAt: new Date().toISOString(),
        },
      },
      { returnDocument: 'after' },
    );
    if (!claimed) return { ignored: true };

    if (mode === 'live') {
      const reservation = await this.budget!.reserve(
        claimed.batchId,
        callId!,
        price!.maxCallCost,
        {
          priceVersion: price!.version,
          provider: price!.provider,
          model: price!.model,
          groupId: claimed.groupId,
          articleId: claimed.articleId,
          jobId: claimed._id,
          attempt: claimed.attempt,
          sectionId: claimed.sectionId,
          task: claimed.sectionId === 'intro' ? 'intro'
            : claimed.sectionId === 'faq' ? 'faq'
              : claimed.sectionId === 'refine' ? 'refine' : 'section',
        },
      );
      if (reservation.status === 'denied') {
        if (reservation.reason === 'slots') {
          const waits = (claimed.slotWaits ?? 0) + 1;
          const released = await this.work.updateOne(
            { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
            { $set: { status: 'queued', leaseToken: null, leaseUntil: null, slotWaits: waits, updatedAt: new Date().toISOString() } },
          );
          if (released.modifiedCount === 1) {
            const waiting = await this.work.findOne({ _id: claimed._id });
            if (waiting) await this.enqueueStage(waiting, SLOT_RETRY_MS);
          }
          return { status: 'waiting', reason: 'slots' };
        }
        await this.work.updateOne(
          { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
          { $set: {
            status: 'failed',
            reason: reservation.reason === 'budget' ? 'Dự toán còn lại không đủ cho lượt gọi tiếp theo.' : 'Ngân sách live chưa sẵn sàng; cần đối soát trước khi tiếp tục.',
            retryDisabled: true,
            leaseToken: null,
            leaseUntil: null,
            updatedAt: new Date().toISOString(),
          } },
        );
        await this.refreshBatchStatus(claimed.batchId);
        return { status: 'failed', reason: reservation.reason };
      }
      if (reservation.status === 'existing') {
        await this.budget!.markUncertain(callId!);
        await this.failLiveForReconciliation(claimed, token, 'Đã có reservation cho lần gọi này nhưng không có kết quả stage; cần đối soát.');
        return { status: 'failed', reconciliationRequired: true };
      }
      const authorized = await this.work.updateOne(
        {
          _id: claimed._id,
          attempt: claimed.attempt,
          status: 'running',
          leaseToken: token,
          leaseUntil: { $gt: new Date() },
        },
        { $set: { dispatchAuthorizedAt: new Date(), updatedAt: new Date().toISOString() } },
      );
      const activeBatch = authorized.modifiedCount === 1
        ? await this.batches.findOne({ _id: claimed.batchId, cancelRequested: false })
        : null;
      if (authorized.modifiedCount !== 1 || !activeBatch) {
        const released = await this.budget!.release(callId!);
        if (!released) {
          await this.budget!.markUncertain(callId!);
          await this.failLiveForReconciliation(claimed, token, 'Dispatch bị hủy nhưng reservation chưa giải phóng; cần đối soát.');
        }
        await this.work.updateOne(
          { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
          { $set: { status: 'cancelled', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
        );
        return { ignored: true, dispatched: false };
      }
    }

    const payload = {
      jobId: claimed._id,
      attempt: claimed.attempt,
      leaseToken: token,
      snapshotId: claimed.snapshotId,
      articleId: claimed.articleId,
      expectedVersionId: claimed.expectedVersionId,
      sectionId: claimed.sectionId,
      ...(mode === 'live' ? {
        mode: 'live',
        callId,
        grant: {
          provider: price!.provider,
          model: price!.model,
          inputTokenLimit: price!.inputTokenLimit,
          outputTokenLimit: price!.outputTokenLimit,
        },
      } : {}),
    };
    try {
      if (mode === 'mock') {
        const staged = await this.writerRequest('/internal/writing/jobs', 'POST', undefined, payload);
        if (staged.status !== 'staged' || typeof staged.outputId !== 'string') {
          throw new Error('Writer mock output was not staged.');
        }
        const accepted = await this.work.updateOne(
          {
            _id: claimed._id,
            attempt: claimed.attempt,
            status: 'running',
            leaseToken: token,
            leaseUntil: { $gt: new Date() },
          },
          { $set: {
            status: 'committing',
            outputId: staged.outputId,
            usage: MOCK_USAGE,
            leaseUntil: null,
            updatedAt: new Date().toISOString(),
          } },
        );
        if (accepted.modifiedCount !== 1) return { ignored: true };
        const committing = await this.work.findOne({ _id: claimed._id });
        if (committing) await this.enqueueCommit(committing);
        return { status: 'committing', outputId: staged.outputId, mode };
      }

      const staged = await requestLiveStage(this.env.WRITER_URL, this.env.API_KEY, payload, LIVE_REQUEST_MS);
      if (staged.status === 422 && ['JOB_NOT_DISPATCHED', 'JOB_REFINE_BLOCKED'].includes(String(staged.body.code))) {
        const released = await this.budget!.release(callId!);
        const update = await this.work.updateOne(
          { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
          { $set: {
            status: 'failed',
            reason: !released ? 'Reservation chưa được giải phóng; cần đối soát.'
              : typeof staged.body.message === 'string' ? staged.body.message : 'Writer xác nhận yêu cầu chưa được gửi; có thể thử lại.',
            ...(staged.body.code === 'JOB_REFINE_BLOCKED' ? { retryDisabled: true } : {}),
            ...(!released ? { retryDisabled: true, reconciliationRequired: true } : {}),
            leaseToken: null,
            leaseUntil: null,
            updatedAt: new Date().toISOString(),
          } },
        );
        if (update.modifiedCount !== 1 && !released) await this.budget!.markUncertain(callId!);
        await this.refreshBatchStatus(claimed.batchId);
        return { status: 'failed', dispatched: false, reconciliationRequired: !released };
      }
      if (staged.status < 200 || staged.status >= 300) {
        throw new Error(`Writer live returned ${staged.status}.`);
      }
      if (staged.body.status !== 'staged' && staged.body.status !== 'rejected') {
        throw new Error('Writer live trả trạng thái stage không hợp lệ.');
      }
      const actualCost = chargeBatchUsage(price!, staged.body.usage);
      const usage = {
        ...(staged.body.usage as Record<string, unknown>),
        mode: 'live',
        cost: actualCost,
        currency: 'USD',
      };
      const settled = await this.budget!.settle(callId!, actualCost, usage);
      if (!settled) {
        await this.budget!.markUncertain(callId!);
        throw new Error('Không ghi nhận được usage của lời gọi live.');
      }
      if (actualCost > price!.maxCallCost) {
        await this.pauseBatchForOverrun(claimed.batchId, 'Usage live vượt số tiền đã reserve; lượt còn lại đã dừng.');
      }
      if (staged.body.status === 'rejected') {
        const failed = await this.work.updateOne(
          { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
          { $set: {
            status: 'failed',
            usage,
            actualCost,
            reason: typeof staged.body.reason === 'string' ? staged.body.reason : 'Writer từ chối lượt live.',
            leaseToken: null,
            leaseUntil: null,
            updatedAt: new Date().toISOString(),
          } },
        );
        if (failed.modifiedCount !== 1) {
          await this.work.updateOne(
            { _id: claimed._id, attempt: claimed.attempt, status: 'cancelled' },
            { $set: { usage, actualCost, leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
          );
        }
        await this.refreshBatchStatus(claimed.batchId);
        return { status: 'failed', usage };
      }
      if (typeof staged.body.outputId !== 'string' || staged.body.outputId.length === 0) {
        throw new Error('Writer live không trả outputId.');
      }
      const accepted = await this.work.updateOne(
        {
          _id: claimed._id,
          attempt: claimed.attempt,
          status: 'running',
          leaseToken: token,
          leaseUntil: { $gt: new Date() },
        },
        { $set: {
          status: 'committing',
          outputId: staged.body.outputId,
          usage,
          actualCost,
          leaseUntil: null,
          updatedAt: new Date().toISOString(),
        } },
      );
      if (accepted.modifiedCount !== 1) {
        await this.work.updateOne(
          { _id: claimed._id, attempt: claimed.attempt, status: 'cancelled' },
          { $set: { usage, actualCost, leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
        );
        return { ignored: true };
      }
      const committing = await this.work.findOne({ _id: claimed._id });
      if (committing) await this.enqueueCommit(committing);
      return { status: 'committing', outputId: staged.body.outputId, mode };
    } catch (error) {
      if (mode === 'live') {
        await this.budget!.markUncertain(callId!);
        await this.failLiveForReconciliation(
          claimed,
          token,
          'Kết quả stage live chưa thể xác minh; reservation được giữ để đối soát.',
        );
        return { status: 'failed', reconciliationRequired: true };
      }
      await this.work.updateOne(
        { _id: claimed._id, attempt: claimed.attempt, status: 'running', leaseToken: token },
        { $set: { status: 'failed', reason: 'Không thể tạo bản mock.', leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString() } },
      );
      await this.refreshBatchStatus(claimed.batchId);
      return { status: 'failed' };
    }
  }

  private async commitAccepted(data: WritingBatchQueueData) {
    const row = await this.work.findOne({
      _id: data.workId,
      attempt: data.attempt,
      status: 'committing',
    });
    if (!row?.outputId || !row.leaseToken) return { ignored: true };
    const path = `/internal/writing/jobs/${encodeURIComponent(row._id)}/commit`;
    const response = await fetch(`${this.env.WRITER_URL.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'x-internal-key': this.env.API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ attempt: row.attempt, leaseToken: row.leaseToken, outputId: row.outputId }),
      signal: AbortSignal.timeout(5000),
    });
    const result = await response.json().catch(() => ({}));
    const commitFilter = { _id: row._id, attempt: row.attempt, status: 'committing' as const, outputId: row.outputId };
    if (response.status === 409 && ['STALE_VERSION', 'ARTICLE_APPROVED', 'SNAPSHOT_MISMATCH'].includes(result.code)) {
      await this.work.updateOne(commitFilter, { $set: {
        status: 'failed', retryDisabled: true, leaseToken: null,
        reason: 'Bản viết đã thay đổi hoặc đã duyệt. Kết quả trả về không được ghi đè.',
        updatedAt: new Date().toISOString(),
      } });
      await this.refreshBatchStatus(row.batchId);
      return { status: 'failed' };
    }
    if (!response.ok || result.status !== 'committed' || !Number.isSafeInteger(result.versionId)) {
      throw new Error('Writer commit response is invalid.');
    }
    const committed = await this.work.updateOne(
      commitFilter,
      {
        $set: {
          status: 'completed',
          versionId: result.versionId,
          ...(typeof result.reason === 'string' ? { reason: result.reason } : {}),
          ...(row.mode === 'live' ? {} : { usage: MOCK_USAGE }),
          leaseToken: null,
          updatedAt: new Date().toISOString(),
        },
      },
    );
    if (committed.modifiedCount === 1) {
      const next = await this.work.findOne({
        batchId: row.batchId,
        articleId: row.articleId,
        status: 'waiting',
        sectionOrder: (row.sectionOrder ?? 0) + 1,
      });
      if (next?.sectionId === 'refine' && result.needsReview === true) {
        await this.work.updateOne({ _id: next._id, status: 'waiting' }, { $set: {
          status: 'failed', retryDisabled: true,
          reason: typeof result.reason === 'string' ? result.reason : 'Bản nháp còn lỗi chặn; bỏ qua refine tự động.',
          updatedAt: new Date().toISOString(),
        } });
      } else if (next && await this.activateNextSection(next, result.versionId)) {
        await this.enqueueStage(next);
      }
    }
    await this.refreshBatchStatus(row.batchId);
    return { status: 'completed', versionId: result.versionId, mode: row.mode ?? 'mock' };
  }

  private async activateNextSection(row: WorkDoc, versionId: number): Promise<boolean> {
    if ((row.mode ?? 'mock') === 'live' ? !this.env.WRITING_BATCH_LIVE_ENABLED : !this.env.WRITING_BATCH_MOCK_ENABLED) return false;
    const batch = await this.batches.findOne({ _id: row.batchId });
    if (!batch || batch.cancelRequested || batch.stopReason) return false;
    const activated = await this.work.updateOne(
      { _id: row._id, status: 'waiting' },
      { $set: { status: 'queued', expectedVersionId: versionId, updatedAt: new Date().toISOString() } },
    );
    return activated.modifiedCount === 1;
  }

  private async enqueueCommit(row: WorkDoc): Promise<void> {
    const jobId = `${row._id}-commit-a${row.attempt}`;
    const existing = await this.queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'waiting' || state === 'active' || state === 'delayed') return;
      await existing.remove();
    }
    await this.queue.add(
      'commit-section',
      { workId: row._id, attempt: row.attempt, phase: 'commit' } satisfies WritingBatchQueueData,
      {
        jobId,
        attempts: 2,
        backoff: { type: 'fixed', delay: 1000 },
        removeOnComplete: true,
        removeOnFail: { age: 3600 },
      },
    );
  }

  private async recover(): Promise<void> {
    const queuedPreparations = await this.preparations.find({ status: 'queued' }).toArray();
    for (const prep of queuedPreparations) {
      const batch = await this.batches.findOne({ _id: prep.batchId });
      if (batch && !batch.cancelRequested && this.env.WRITING_BATCH_LIVE_ENABLED) await this.enqueuePreparations(batch._id);
    }
    const expiredPreparations = await this.preparations.find({ status: 'running', leaseUntil: { $lte: new Date() } }).toArray();
    for (const prep of expiredPreparations) {
      const price = readBatchPricing(this.env.WRITING_BATCH_PRICING_JSON);
      let recovered = false;
      if (price && prep.leaseToken && this.budget) {
        try {
          const result = await this.writerRequest(
            `/internal/writing/batches/topics/attempts/${encodeURIComponent(prep._id)}/${prep.attempt}`,
            'GET', undefined, undefined, 5_000, { 'x-writing-lease': prep.leaseToken },
          );
          const finalized = await this.finalizePreparation(prep, price, result);
          recovered = finalized.status === 'prepared' || finalized.status === 'needs_review';
        } catch { /* A pending or unknown Writer result is never resubmitted. */ }
      }
      if (!recovered) {
        if (this.budget) await this.budget.markUncertain(prep.callId);
        await this.preparations.updateOne({ _id: prep._id, status: 'running', attempt: prep.attempt }, { $set: {
          status: 'failed', reconciliationRequired: true, reason: 'Kết quả tạo dàn ý chưa xác minh sau khi worker dừng, cần đối soát.',
          leaseToken: null, leaseUntil: null, updatedAt: new Date().toISOString(),
        } });
        await this.batches.updateOne({ _id: prep.batchId }, { $set: { status: 'failed', stopReason: UNVERIFIED_OUTLINE } });
      }
    }
    const preparedBatches = await this.preparations.distinct('batchId', { status: 'prepared' });
    for (const batchId of preparedBatches) {
      const pending = await this.preparations.countDocuments({ batchId, status: { $ne: 'prepared' } });
      const batch = await this.batches.findOne({ _id: batchId, status: 'preparing', cancelRequested: false });
      if (!batch || pending) continue;
      await this.startPreparedBatch(batch, await this.preparations.find({ batchId, status: 'prepared' }).toArray());
    }
    const preparing = await this.batches.find({ status: 'preparing' }).toArray();
    for (const batch of preparing) {
      const mode = this.batchMode(batch);
      const enabled = mode === 'mock' ? this.env.WRITING_BATCH_MOCK_ENABLED : this.env.WRITING_BATCH_LIVE_ENABLED;
      if (!enabled) continue;
      try {
        if (mode === 'live') {
          const plan = await this.livePlan(batch.selection);
          if (plan.reason || plan.price?.version !== batch.priceVersion) continue;
          if (plan.pendingTopics.length) {
            await this.ensurePreparationRecords(batch, plan.pendingTopics);
            await this.enqueuePreparations(batch._id);
            continue;
          }
          await this.initializeBatch(batch, plan.snapshots);
        } else {
          await this.initializeBatch(batch);
        }
      } catch {
        // Retry preparation on the next recovery tick.
      }
    }
    const now = new Date();
    const expired = await this.work.find({ status: 'running', leaseUntil: { $lte: now } }).toArray();
    for (const row of expired) {
      if ((row.mode ?? 'mock') === 'live') {
        if (row.callId && this.budget) await this.budget.markUncertain(row.callId);
        await this.work.updateOne(
          { _id: row._id, status: 'running', attempt: row.attempt, leaseUntil: { $lte: now } },
          { $set: {
            status: 'failed',
            reconciliationRequired: true,
            retryDisabled: true,
            reason: 'Live stage hết lease; reservation được giữ để đối soát trước khi tiếp tục.',
            leaseToken: null,
            leaseUntil: null,
            updatedAt: now.toISOString(),
          } },
        );
        await this.refreshBatchStatus(row.batchId);
        continue;
      }
      if (row.attempt >= MAX_ATTEMPTS) {
        await this.work.updateOne(
          { _id: row._id, status: 'running', attempt: row.attempt, leaseUntil: { $lte: now } },
          { $set: { status: 'failed', reason: 'Worker đã mất lease.', leaseToken: null, leaseUntil: null, updatedAt: now.toISOString() } },
        );
      } else {
        const result = await this.work.updateOne(
          { _id: row._id, status: 'running', attempt: row.attempt, leaseUntil: { $lte: now } },
          { $set: { status: 'queued', attempt: row.attempt + 1, leaseToken: null, leaseUntil: null, updatedAt: now.toISOString() } },
        );
        if (result.modifiedCount === 1) {
          const next = await this.work.findOne({ _id: row._id });
          if (next && this.env.WRITING_BATCH_MOCK_ENABLED) await this.enqueueStage(next);
        }
      }
    }
    if (this.env.WRITING_BATCH_LIVE_ENABLED || this.env.WRITING_BATCH_MOCK_ENABLED) {
      for await (const row of this.work.find({ status: 'waiting' })) {
        const predecessor = await this.work.findOne({
          batchId: row.batchId, articleId: row.articleId, sectionOrder: (row.sectionOrder ?? 0) - 1,
          status: 'completed',
        });
        if (predecessor?.versionId) await this.activateNextSection(row, predecessor.versionId);
      }
    }
    if (this.env.WRITING_BATCH_MOCK_ENABLED || this.env.WRITING_BATCH_LIVE_ENABLED) await this.enqueuePending();
    const committing = await this.work.find({ status: 'committing' }).toArray();
    for (const row of committing) await this.enqueueCommit(row);
  }

  private async refreshBatchStatus(batchId: string): Promise<void> {
    const rows = await this.work.find({ batchId }).toArray();
    const batch = await this.batches.findOne({ _id: batchId }, { projection: { status: 1 } });
    const status = this.batchStatus(rows, batch?.status ?? 'queued');
    await this.batches.updateOne(
      { _id: batchId },
      { $set: { status, updatedAt: new Date().toISOString() } },
    );
  }

  private batchStatus(rows: WorkDoc[], fallback: BatchStatus): BatchStatus {
    if (rows.some((row) => row.status === 'running' || row.status === 'committing')) return 'running';
    if (rows.some((row) => row.status === 'queued')) return 'queued';
    if (rows.some((row) => row.status === 'preparing')) return 'preparing';
    if (rows.length > 0 && rows.every((row) => row.status === 'completed')) return 'completed';
    if (rows.length > 0 && rows.every((row) => row.status === 'cancelled')) return 'cancelled';
    if (rows.some((row) => row.status === 'completed')
      && (rows.some((row) => row.status === 'failed' || row.status === 'cancelled'))) return 'partial';
    if (rows.some((row) => row.status === 'completed')) return 'partial';
    if (rows.some((row) => row.status === 'cancelled') && rows.some((row) => row.status === 'failed')) return 'partial';
    if (rows.some((row) => row.status === 'failed')) return 'failed';
    return fallback;
  }

  private articleStatusForRows(rows: WorkDoc[]): string {
    if (rows.length === 0) return 'queued';
    if (rows.some((row) => row.status === 'running' || row.status === 'committing')) return 'running';
    if (rows.some((row) => row.status === 'failed')) return 'failed';
    if (rows.some((row) => row.status === 'queued' || row.status === 'preparing' || row.status === 'waiting')) return 'queued';
    if (rows.every((row) => row.status === 'completed')) return 'ready';
    if (rows.some((row) => row.status === 'cancelled')) return 'cancelled';
    return 'queued';
  }

  private batchMode(batch: Pick<BatchDoc, 'mode' | 'selection'> | null): BatchMode {
    return batch?.mode ?? batch?.selection?.mode ?? 'mock';
  }

  private async failQueued(row: WorkDoc, reason: string, retryDisabled: boolean): Promise<void> {
    await this.work.updateOne(
      { _id: row._id, attempt: row.attempt, status: 'queued' },
      { $set: { status: 'failed', reason, retryDisabled, updatedAt: new Date().toISOString() } },
    );
    await this.refreshBatchStatus(row.batchId);
  }

  private async failLiveForReconciliation(row: WorkDoc, token: string, reason: string): Promise<void> {
    const fields = {
      reconciliationRequired: true,
      retryDisabled: true,
      reason,
      leaseToken: null,
      leaseUntil: null,
      updatedAt: new Date().toISOString(),
    };
    const failed = await this.work.updateOne(
      { _id: row._id, attempt: row.attempt, status: 'running', leaseToken: token },
      { $set: { ...fields, status: 'failed' } },
    );
    if (failed.modifiedCount !== 1) {
      await this.work.updateOne(
        { _id: row._id, attempt: row.attempt, status: 'cancelled' },
        { $set: fields },
      );
    }
    await this.refreshBatchStatus(row.batchId);
  }

  private async pauseBatchForOverrun(batchId: string, reason: string): Promise<void> {
    await this.batches.updateOne(
      { _id: batchId, stopReason: { $exists: false } },
      { $set: { status: 'failed', stopReason: reason, cancelRequested: true, updatedAt: new Date().toISOString() } },
    );
    await this.work.updateMany(
      { batchId, status: { $in: ['preparing', 'waiting', 'queued'] } },
      { $set: { status: 'cancelled', reason, updatedAt: new Date().toISOString() } },
    );
    await this.preparations.updateMany(
      { batchId, status: 'queued' },
      { $set: { status: 'cancelled', reason, updatedAt: new Date().toISOString() } },
    );
    await this.refreshBatchStatus(batchId);
  }

  private async requireBatch(batchId: string, owner: string): Promise<BatchDoc> {
    const batch = await this.batches.findOne({ _id: batchId, owner });
    if (!batch) throw new NotFoundException('Không có lượt viết này.');
    return batch;
  }

  private async redisReadyWithinDeadline(): Promise<boolean> {
    if (this.redis.status === 'ready') return true;
    if (this.redis.status === 'end') return false;
    if (!this.redisReadyCheck) {
      this.redisReadyCheck = new Promise<boolean>((resolve) => {
        const finish = (ready: boolean) => {
          clearTimeout(timer);
          this.redis.removeListener('ready', onReady);
          this.redis.removeListener('end', onEnd);
          resolve(ready);
        };
        const onReady = () => finish(true);
        const onEnd = () => finish(false);
        const timer = setTimeout(() => finish(false), 400);
        this.redis.once('ready', onReady);
        this.redis.once('end', onEnd);
        if (this.redis.status === 'wait') {
          void this.redis.connect().then(onReady).catch(() => finish(false));
        }
      }).finally(() => {
        this.redisReadyCheck = undefined;
      });
    }
    return this.redisReadyCheck;
  }

  private async readApprovedArticle(group: BatchGroup): Promise<number | null> {
    try {
      const { approvedArticleId } = await this.writerRequest(
        `/writing/groups/${encodeURIComponent(group.groupId)}`, 'GET', undefined, undefined, 800,
      );
      return group.articles.find(({ articleId }) => articleId === approvedArticleId)?.articleId ?? null;
    } catch {
      return null;
    }
  }

  private async writerRequest(path: string, method: 'GET' | 'POST', owner?: string, body?: unknown, timeout = 5000, extraHeaders: Record<string, string> = {}): Promise<Record<string, any>> {
    try {
      const response = await fetch(`${this.env.WRITER_URL.replace(/\/$/, '')}${path}`, {
        method,
        headers: {
          'x-internal-key': this.env.API_KEY,
          ...extraHeaders,
          ...(owner ? { 'x-user-email': owner } : {}),
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(timeout),
      });
      const result = await response.json().catch(() => ({})) as Record<string, any>;
      if (!response.ok) throw new Error(`Writer returned ${response.status}`);
      return result;
    } catch {
      throw new ServiceUnavailableException('Redis hoặc Writer mock worker chưa sẵn sàng.');
    }
  }

  private badRequest(error: { issues: { path: PropertyKey[]; message: string }[] }): BadRequestException {
    return new BadRequestException(
      error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '),
    );
  }
}

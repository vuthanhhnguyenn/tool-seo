import { Inject, Injectable } from '@nestjs/common';
import type { Editable, KeywordSource, RunStatus } from '@seo/shared';
import type { Collection, Db } from 'mongodb';
import { nextId } from '../../core/db/counters';
import { fromDoc, toDoc } from '../../core/db/ids';
import { MONGO } from '../../core/db/mongo.module';
import {
  type ClusterRow,
  KEYWORD,
  type KeywordRow,
  type RunRow,
} from './db/collections';

export const DEFAULT_BUDGET = 30;
/** Shown until a worker takes the run up. */
const WAITING = 'Đang chờ tới lượt';

export type { ClusterRow, KeywordRow, RunRow };

type RunDoc = Omit<RunRow, 'id'> & { _id: number };
type KeywordDoc = Omit<KeywordRow, 'id'> & { _id: number };
type ClusterDoc = Omit<ClusterRow, 'id'> & { _id: number };

export const aiValue = <T>(ai: T, aiReason?: string): Editable<T> => ({
  ai,
  aiReason,
  edited: null,
  editedBy: null,
  editedAt: null,
});

const seedKey = (seeds: string[]) =>
  seeds
    .map((seed) =>
      seed
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/đ/g, 'd')
        .trim(),
    )
    .sort()
    .join('\u0000');

const MAX_LOG = 60;

/** Reason on words the AI could not answer for; a resumed run asks about them again. */
export const NOT_JUDGED = 'AI chưa chấm được';

export const BUSY_RUN: RunStatus[] = [
  'collecting',
  'filtering',
  'searching',
  'clustering',
];

/** Older runs have no sign of life; their creation time stands in for it. */
const silentSince = (before: string) => ({
  status: { $in: BUSY_RUN },
  createdAt: { $lt: before },
  $or: [{ aliveAt: { $exists: false } }, { aliveAt: { $lt: before } }],
});

@Injectable()
export class ResearchRepo {
  private readonly progressValues = new Map<number, number>();
  private readonly runCol: Collection<RunDoc>;
  private readonly keywordCol: Collection<KeywordDoc>;
  private readonly clusterCol: Collection<ClusterDoc>;

  constructor(@Inject(MONGO) private readonly db: Db) {
    this.runCol = db.collection<RunDoc>(KEYWORD.runs);
    this.keywordCol = db.collection<KeywordDoc>(KEYWORD.keywords);
    this.clusterCol = db.collection<ClusterDoc>(KEYWORD.clusters);
  }

  async createRun(
    seeds: string[],
    groupId: number,
    auto: boolean,
    startedBy: string,
    newProduct = false,
  ): Promise<number> {
    const id = await nextId(this.db, KEYWORD.runs);
    await this.runCol.insertOne(
      toDoc<RunRow>({
        id,
        seeds,
        groupId,
        auto,
        newProduct,
        startedBy,
        status: 'collecting',
        budget: DEFAULT_BUDGET,
        notes: [],
        error: null,
        createdAt: new Date().toISOString(),
        progress: 0,
        progressLabel: WAITING,
      }),
    );
    return id;
  }

  async findSimilarRun(
    seeds: string[],
    groupId: number,
    sinceIso: string,
  ): Promise<{ id: number; createdAt: string } | undefined> {
    const wanted = seedKey(seeds);
    const docs = await this.runCol
      .find({
        groupId,
        status: 'done',
        createdAt: { $gte: sinceIso },
      })
      .sort({ createdAt: 1, _id: 1 })
      .toArray();

    const match = docs.find((doc) => seedKey(doc.seeds) === wanted);
    return match ? { id: match._id, createdAt: match.createdAt } : undefined;
  }

  async run(id: number): Promise<RunRow | undefined> {
    const doc = await this.runCol.findOne({ _id: id });
    return doc ? this.withNewProduct(fromDoc(doc)) : undefined;
  }

  async runs(): Promise<RunRow[]> {
    const docs = await this.runCol.find().sort({ _id: 1 }).toArray();
    return docs.map((doc) => this.withNewProduct(fromDoc(doc))).reverse();
  }

  async runsPage(
    limit: number,
    offset: number,
    status: string | undefined,
    query: string | undefined,
    groupIds: number[],
  ): Promise<{ items: RunRow[]; total: number }> {
    const filter: Record<string, unknown> = {};
    if (status === 'done') filter.status = 'done';
    else if (status === 'busy') filter.status = { $in: BUSY_RUN };
    else if (status && status !== 'all') filter.status = status;

    const search = query?.trim();
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const alternatives: Record<string, unknown>[] = [
        { seeds: { $elemMatch: { $regex: escaped, $options: 'i' } } },
      ];
      const id = Number(search.replace(/^#/, ''));
      if (Number.isSafeInteger(id) && id > 0) alternatives.push({ _id: id });
      if (groupIds.length > 0)
        alternatives.push({ groupId: { $in: groupIds } });
      filter.$or = alternatives;
    }

    const [docs, total] = await Promise.all([
      this.runCol
        .find(filter)
        .sort({ _id: -1 })
        .skip(offset)
        .limit(limit)
        .toArray(),
      this.runCol.countDocuments(filter),
    ]);
    return {
      items: docs.map((doc) => this.withNewProduct(fromDoc(doc))),
      total,
    };
  }

  /** Runs written before the new product switch existed read as switched off. */
  private withNewProduct(row: RunRow): RunRow {
    return { ...row, newProduct: row.newProduct ?? false };
  }

  async setStatus(
    id: number,
    status: RunStatus,
    error: string | null = null,
  ): Promise<void> {
    await this.runCol.updateOne(
      { _id: id },
      { $set: { status, error, aliveAt: new Date().toISOString() } },
    );
  }

  async beat(id: number): Promise<void> {
    await this.runCol.updateOne(
      { _id: id },
      { $set: { aliveAt: new Date().toISOString() } },
    );
  }

  async silentRuns(before: string): Promise<number[]> {
    const docs = await this.runCol
      .find(silentSince(before), { projection: { _id: 1 } })
      .toArray();
    return docs.map((doc) => doc._id);
  }

  async closeSilent(id: number, before: string, error: string): Promise<void> {
    await this.runCol.updateOne(
      { _id: id, ...silentSince(before) },
      { $set: { status: 'failed', error } },
    );
  }

  /** Percent of the current phase and one line saying what is happening. */
  async progress(id: number, percent: number, label: string): Promise<void> {
    const current = (await this.run(id))?.progress ?? 0;
    const next = Math.max(
      this.progressValues.get(id) ?? 0,
      current,
      Math.round(percent),
    );
    this.progressValues.set(id, next);
    // Parallel workers write out of order; the filter keeps the bar from going back.
    await this.runCol.updateOne(
      { _id: id, progress: { $lte: next } },
      {
        $set: { progress: next, progressLabel: label },
        $push: {
          log: {
            $each: [{ at: new Date().toISOString(), label }],
            $slice: -MAX_LOG,
          },
        },
      },
    );
  }

  async resetProgress(id: number): Promise<void> {
    this.progressValues.delete(id);
    await this.runCol.updateOne(
      { _id: id },
      { $set: { progress: 0, progressLabel: WAITING, log: [] } },
    );
  }

  /** The run keeps words about goods the company does not sell yet. */
  async markNewProduct(id: number, why: string): Promise<void> {
    await this.runCol.updateOne({ _id: id }, { $set: { newProduct: true } });
    await this.note(id, why);
  }

  async note(id: number, ...lines: string[]): Promise<void> {
    if (lines.length === 0) return;
    await this.runCol.updateOne(
      { _id: id },
      { $push: { notes: { $each: lines } } },
    );
  }

  /** Rows written before the location step existed still answer with a usable value. */
  private withLocation(row: KeywordRow): KeywordRow {
    return {
      ...row,
      location: row.location ?? aiValue<string | null>(null),
      relevance: row.relevance ?? null,
      // Rows written before the filter kept its lean.
      suggestion: row.suggestion ?? null,
    };
  }

  async keywords(runId: number): Promise<KeywordRow[]> {
    const docs = await this.keywordCol
      .find({ runId })
      .sort({ _id: 1 })
      .toArray();
    return docs.map((doc) => this.withLocation(fromDoc(doc)));
  }

  async keyword(id: number): Promise<KeywordRow | undefined> {
    const doc = await this.keywordCol.findOne({ _id: id });
    return doc ? this.withLocation(fromDoc(doc)) : undefined;
  }

  async addKeywords(
    runId: number,
    items: {
      text: string;
      source: KeywordSource;
      seenIn?: ('google' | 'ddg')[];
    }[],
    status: 'new' | 'review' = 'new',
  ): Promise<void> {
    for (const item of items) {
      const id = await nextId(this.db, KEYWORD.keywords);
      await this.keywordCol.insertOne(
        toDoc<KeywordRow>({
          id,
          runId,
          text: item.text,
          source: item.source,
          status: aiValue(status),
          groupId: aiValue<number | null>(null),
          clusterId: aiValue<number | null>(null),
          location: aiValue<string | null>(null),
          dropReason: null,
          confidence: null,
          relevance: null,
          reason: null,
          volume: null,
          serpState: 'none',
          seenIn: item.seenIn ?? [],
          doubtful: false,
          suggestion: null,
        }),
      );
    }
  }

  async updateKeyword(id: number, patch: Partial<KeywordRow>): Promise<void> {
    await this.keywordCol.updateOne({ _id: id }, { $set: patch });
  }

  async clusters(runId: number): Promise<ClusterRow[]> {
    const docs = await this.clusterCol
      .find({ runId })
      .sort({ _id: 1 })
      .toArray();
    return docs.map(fromDoc);
  }

  async cluster(id: number): Promise<ClusterRow | undefined> {
    const doc = await this.clusterCol.findOne({ _id: id });
    return doc ? fromDoc(doc) : undefined;
  }

  async addCluster(
    runId: number,
    c: Omit<ClusterRow, 'id' | 'runId'>,
  ): Promise<number> {
    const id = await nextId(this.db, KEYWORD.clusters);
    await this.clusterCol.insertOne(toDoc<ClusterRow>({ id, runId, ...c }));
    return id;
  }

  async updateCluster(id: number, patch: Partial<ClusterRow>): Promise<void> {
    await this.clusterCol.updateOne({ _id: id }, { $set: patch });
  }

  async clearClusters(runId: number): Promise<void> {
    await this.clusterCol.deleteMany({ runId });
  }
}

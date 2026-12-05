import { Inject, Injectable } from '@nestjs/common';
import type { Editable, KeywordSource, RunStatus } from '@seo/shared';
import { eq } from 'drizzle-orm';
import { DB, type Db } from '../../core/db/db.module';
import { clusters, keywords, researchRuns } from './db/schema';

export const DEFAULT_BUDGET = 30;

export type KeywordRow = typeof keywords.$inferSelect;
export type ClusterRow = typeof clusters.$inferSelect;
export type RunRow = typeof researchRuns.$inferSelect;

export const aiValue = <T>(ai: T, aiReason?: string): Editable<T> => ({
  ai,
  aiReason,
  edited: null,
  editedBy: null,
  editedAt: null,
});

@Injectable()
export class ResearchRepo {
  private readonly progressValues = new Map<number, number>();
  constructor(@Inject(DB) private readonly db: Db) {}

  createRun(
    seeds: string[],
    groupId: number,
    auto: boolean,
    startedBy: string,
    newProduct = false,
  ): number {
    return this.db
      .insert(researchRuns)
      .values({
        seeds,
        groupId,
        auto,
        newProduct,
        startedBy,
        status: 'collecting',
        budget: DEFAULT_BUDGET,
        notes: [],
        createdAt: new Date().toISOString(),
      })
      .returning()
      .get().id;
  }

  run(id: number): RunRow | undefined {
    return this.db
      .select()
      .from(researchRuns)
      .where(eq(researchRuns.id, id))
      .get();
  }

  runs(): RunRow[] {
    return this.db.select().from(researchRuns).all().reverse();
  }

  setStatus(id: number, status: RunStatus, error: string | null = null): void {
    this.db
      .update(researchRuns)
      .set({ status, error })
      .where(eq(researchRuns.id, id))
      .run();
  }

  /** Percent of the current phase and one line saying what is happening. */
  progress(id: number, percent: number, label: string): void {
    const current = this.run(id)?.progress ?? 0;
    const next = Math.max(
      this.progressValues.get(id) ?? 0,
      current,
      Math.round(percent),
    );
    this.progressValues.set(id, next);
    this.db
      .update(researchRuns)
      .set({ progress: next, progressLabel: label })
      .where(eq(researchRuns.id, id))
      .run();
  }

  resetProgress(id: number): void {
    this.progressValues.delete(id);
    this.db
      .update(researchRuns)
      .set({ progress: 0 })
      .where(eq(researchRuns.id, id))
      .run();
  }

  note(id: number, ...lines: string[]): void {
    const run = this.run(id);
    if (!run || lines.length === 0) return;
    this.db
      .update(researchRuns)
      .set({ notes: [...run.notes, ...lines] })
      .where(eq(researchRuns.id, id))
      .run();
  }

  keywords(runId: number): KeywordRow[] {
    return this.db
      .select()
      .from(keywords)
      .where(eq(keywords.runId, runId))
      .all();
  }

  keyword(id: number): KeywordRow | undefined {
    return this.db.select().from(keywords).where(eq(keywords.id, id)).get();
  }

  addKeywords(
    runId: number,
    items: {
      text: string;
      source: KeywordSource;
      seenIn?: ('google' | 'ddg')[];
    }[],
    status: 'new' | 'review' = 'new',
  ): void {
    for (const item of items)
      this.db
        .insert(keywords)
        .values({
          runId,
          text: item.text,
          source: item.source,
          status: aiValue(status),
          groupId: aiValue<number | null>(null),
          clusterId: aiValue<number | null>(null),
          serpState: 'none',
          seenIn: item.seenIn ?? [],
        })
        .run();
  }

  updateKeyword(id: number, patch: Partial<KeywordRow>): void {
    this.db.update(keywords).set(patch).where(eq(keywords.id, id)).run();
  }

  clusters(runId: number): ClusterRow[] {
    return this.db
      .select()
      .from(clusters)
      .where(eq(clusters.runId, runId))
      .all();
  }

  cluster(id: number): ClusterRow | undefined {
    return this.db.select().from(clusters).where(eq(clusters.id, id)).get();
  }

  addCluster(runId: number, c: Omit<ClusterRow, 'id' | 'runId'>): number {
    return this.db
      .insert(clusters)
      .values({ runId, ...c })
      .returning()
      .get().id;
  }

  updateCluster(id: number, patch: Partial<ClusterRow>): void {
    this.db.update(clusters).set(patch).where(eq(clusters.id, id)).run();
  }

  clearClusters(runId: number): void {
    this.db.delete(clusters).where(eq(clusters.runId, runId)).run();
  }
}

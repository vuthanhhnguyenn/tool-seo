import { Inject, Injectable } from '@nestjs/common';
import { desc, eq, inArray } from 'drizzle-orm';
import type {
  CandidateDecision,
  CandidateEvidence,
  CandidateMetric,
  Consensus,
  ContentType,
  Editable,
  FitLevel,
  Intent,
  PageKind,
  ReferenceOutlinePayload,
  ReviewRoundDto,
  ReviewRoundStatus,
  ReviewVerdict,
} from '@seo/shared';
import { DB, type Db } from '../../core/db/db.module';
import {
  competitorCandidateReviews,
  competitorComparisons,
  competitorDomainKeywords,
  competitorInsights,
  competitorKeywordCandidates,
  competitorPageClassifications,
  competitorPages,
  competitorPageSections,
  competitorReferenceOutlines,
  competitorReviewCalls,
  competitorReviewRounds,
  competitorRuns,
} from './db/schema';

export type CompetitorRunRow = typeof competitorRuns.$inferSelect;

export type CreateCompetitorRunRow = {
  clusterId: number | null;
  researchMode?: CompetitorRunRow['researchMode'];
  clusterName: string;
  intent: CompetitorRunRow['intent'];
  focusKeyword: string;
  secondaryKeywords: string[];
  status: CompetitorRunRow['status'];
  selectedUrls: string[];
  startedBy: string;
};

@Injectable()
export class CompetitorRepo {
  constructor(@Inject(DB) private readonly db: Db) {}

  createRun(input: CreateCompetitorRunRow): CompetitorRunRow {
    const now = new Date().toISOString();
    return this.db
      .insert(competitorRuns)
      .values({
        ...input,
        researchMode:
          input.researchMode ??
          (input.clusterId === null ? 'keyword' : 'cluster'),
        notes: [],
        error: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning()
      .get();
  }

  runs(): CompetitorRunRow[] {
    return this.db
      .select()
      .from(competitorRuns)
      .orderBy(competitorRuns.createdAt)
      .all()
      .reverse();
  }

  runsPage(
    limit: number,
    offset: number,
  ): {
    items: CompetitorRunRow[];
    total: number;
  } {
    const all = this.runs();
    return {
      items: all.slice(offset, offset + limit),
      total: all.length,
    };
  }

  run(id: number): CompetitorRunRow | undefined {
    return this.db
      .select()
      .from(competitorRuns)
      .where(eq(competitorRuns.id, id))
      .get();
  }

  serpUrls(runId: number): string[] {
    return this.db
      .select({ url: competitorPages.url })
      .from(competitorPages)
      .where(eq(competitorPages.runId, runId))
      .all()
      .map((page) => page.url);
  }

  setSelectedUrls(id: number, urls: string[]): CompetitorRunRow | undefined {
    this.db
      .update(competitorRuns)
      .set({
        selectedUrls: urls,
        status: 'queued',
        error: null,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(competitorRuns.id, id))
      .run();
    return this.run(id);
  }

  setStatus(
    id: number,
    status: CompetitorRunRow['status'],
    error: string | null = null,
  ): CompetitorRunRow | undefined {
    this.db
      .update(competitorRuns)
      .set({ status, error, updatedAt: new Date().toISOString() })
      .where(eq(competitorRuns.id, id))
      .run();
    return this.run(id);
  }

  comparisonPages(runId: number) {
    const pages = this.db
      .select()
      .from(competitorPages)
      .where(eq(competitorPages.runId, runId))
      .all();
    return pages
      .filter((page) => !page.crawlError)
      .map((page) => ({
        ...page,
        sections: this.db
          .select()
          .from(competitorPageSections)
          .where(eq(competitorPageSections.pageId, page.id))
          .all()
          .sort((a, b) => a.position - b.position),
      }));
  }

  saveComparison(runId: number, result: Record<string, unknown>): void {
    const now = new Date().toISOString();
    this.db
      .insert(competitorComparisons)
      .values({
        runId,
        result,
        method: 'rule-based',
        computedAt: now,
      })
      .onConflictDoUpdate({
        target: competitorComparisons.runId,
        set: { result, method: 'rule-based', computedAt: now },
      })
      .run();
  }

  saveInsight(input: {
    runId: number;
    ai: Record<string, unknown>;
    aiReason: string | null;
    promptVersion: string;
    model: string;
  }): void {
    const now = new Date().toISOString();
    this.db
      .insert(competitorInsights)
      .values({
        runId: input.runId,
        ai: input.ai as never,
        aiReason: input.aiReason,
        edited: null,
        editedBy: null,
        editedAt: null,
        promptVersion: input.promptVersion,
        model: input.model,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: competitorInsights.runId,
        set: {
          ai: input.ai as never,
          aiReason: input.aiReason,
          promptVersion: input.promptVersion,
          model: input.model,
          updatedAt: now,
        },
      })
      .run();
  }

  insight(runId: number) {
    return this.db
      .select()
      .from(competitorInsights)
      .where(eq(competitorInsights.runId, runId))
      .get();
  }

  comparison(runId: number) {
    return this.db
      .select()
      .from(competitorComparisons)
      .where(eq(competitorComparisons.runId, runId))
      .get();
  }

  domainKeywords(runId: number) {
    return this.db
      .select()
      .from(competitorDomainKeywords)
      .where(eq(competitorDomainKeywords.runId, runId))
      .all()
      .sort((a, b) => a.rankGroup - b.rankGroup);
  }

  replaceDomainKeywords(
    runId: number,
    rows: {
      keyword: string;
      rankGroup: number;
      rankAbsolute: number | null;
      searchVolume: number | null;
      url: string;
      title: string | null;
      provider: 'dataforseo';
      locationName: string;
      languageName: string;
      fetchedAt: string;
    }[],
  ): void {
    this.db.transaction((tx) => {
      tx.delete(competitorDomainKeywords)
        .where(eq(competitorDomainKeywords.runId, runId))
        .run();
      for (const row of rows)
        tx.insert(competitorDomainKeywords)
          .values({ runId, ...row })
          .run();
    });
  }

  addNote(id: number, line: string): void {
    const run = this.run(id);
    if (!run) return;
    this.db
      .update(competitorRuns)
      .set({
        notes: [...run.notes, line],
        updatedAt: new Date().toISOString(),
      })
      .where(eq(competitorRuns.id, id))
      .run();
  }

  replaceSerpPages(
    runId: number,
    pages: {
      url: string;
      domain: string;
      title: string | null;
      snippet: string | null;
      position: number | null;
    }[],
  ): void {
    this.db.transaction((tx) => {
      tx.delete(competitorPages).where(eq(competitorPages.runId, runId)).run();
      const now = new Date().toISOString();
      for (const page of pages)
        tx.insert(competitorPages)
          .values({
            runId,
            url: page.url,
            domain: page.domain,
            title: page.title,
            metaDescription: null,
            snippet: page.snippet,
            position: page.position,
            pageType: 'unknown',
            h1: null,
            httpStatus: null,
            wordCount: null,
            crawlError: null,
            fetchedAt: null,
            createdAt: now,
            updatedAt: now,
          })
          .run();
    });
  }

  page(runId: number, url: string) {
    return this.db
      .select()
      .from(competitorPages)
      .where(eq(competitorPages.runId, runId))
      .all()
      .find((page) => page.url === url);
  }

  pages(runId: number) {
    return this.db
      .select()
      .from(competitorPages)
      .where(eq(competitorPages.runId, runId))
      .all();
  }

  sections(runId: number) {
    const pages = this.pages(runId);
    const pageIds = new Set(pages.map((page) => page.id));
    return this.db
      .select()
      .from(competitorPageSections)
      .all()
      .filter((section) => pageIds.has(section.pageId))
      .sort((a, b) => a.position - b.position);
  }

  lostEditableData(runId: number): number {
    const insight = this.insight(runId);
    const editedClassifications = this.classifications(runId).filter(
      (c) => c.kind.edited !== null || c.intent.edited !== null,
    ).length;
    const editedCandidates = this.candidates(runId).filter(
      (c) =>
        c.keyword.edited !== null ||
        c.intent.edited !== null ||
        c.contentType.edited !== null ||
        c.decision.edited !== null,
    ).length;
    return (insight?.edited ? 1 : 0) + editedClassifications + editedCandidates;
  }

  prepareRerun(runId: number): void {
    this.db.transaction((tx) => {
      const pages = tx
        .select()
        .from(competitorPages)
        .where(eq(competitorPages.runId, runId))
        .all();
      for (const page of pages)
        tx.delete(competitorPageSections)
          .where(eq(competitorPageSections.pageId, page.id))
          .run();
      tx.delete(competitorPageClassifications)
        .where(eq(competitorPageClassifications.runId, runId))
        .run();
      const candidates = tx
        .select()
        .from(competitorKeywordCandidates)
        .where(eq(competitorKeywordCandidates.runId, runId))
        .all();
      if (candidates.length > 0) {
        tx.delete(competitorCandidateReviews)
          .where(
            inArray(
              competitorCandidateReviews.candidateId,
              candidates.map((c) => c.id),
            ),
          )
          .run();
      }
      tx.delete(competitorKeywordCandidates)
        .where(eq(competitorKeywordCandidates.runId, runId))
        .run();
      const rounds = tx
        .select()
        .from(competitorReviewRounds)
        .where(eq(competitorReviewRounds.runId, runId))
        .all();
      if (rounds.length > 0) {
        tx.delete(competitorReviewCalls)
          .where(
            inArray(
              competitorReviewCalls.roundId,
              rounds.map((r) => r.id),
            ),
          )
          .run();
      }
      tx.delete(competitorReviewRounds)
        .where(eq(competitorReviewRounds.runId, runId))
        .run();
      tx.delete(competitorReferenceOutlines)
        .where(eq(competitorReferenceOutlines.runId, runId))
        .run();
      tx.delete(competitorPages).where(eq(competitorPages.runId, runId)).run();
      tx.delete(competitorComparisons)
        .where(eq(competitorComparisons.runId, runId))
        .run();
      tx.delete(competitorDomainKeywords)
        .where(eq(competitorDomainKeywords.runId, runId))
        .run();
      tx.delete(competitorInsights)
        .where(eq(competitorInsights.runId, runId))
        .run();
      tx.update(competitorRuns)
        .set({
          status: 'awaiting_selection',
          selectedUrls: [],
          error: null,
          notes: [],
          updatedAt: new Date().toISOString(),
        })
        .where(eq(competitorRuns.id, runId))
        .run();
    });
  }

  saveCrawl(
    runId: number,
    url: string,
    data: {
      title: string | null;
      metaDescription: string | null;
      h1: string | null;
      pageType:
        'blog' | 'product' | 'category' | 'marketplace' | 'other' | 'unknown';
      httpStatus: number | null;
      wordCount: number | null;
      contentExcerpt?: string | null;
      schemaTypes?: string[];
      crawlError: string | null;
      fetchedAt: string | null;
      sections: { tag: 'h1' | 'h2' | 'h3'; text: string; position: number }[];
    },
  ): void {
    this.db.transaction((tx) => {
      const page = tx
        .select()
        .from(competitorPages)
        .where(eq(competitorPages.runId, runId))
        .all()
        .find((item) => item.url === url);
      if (!page) return;

      const now = new Date().toISOString();
      tx.update(competitorPages)
        .set({
          title: data.title,
          metaDescription: data.metaDescription,
          h1: data.h1,
          pageType: data.pageType,
          httpStatus: data.httpStatus,
          wordCount: data.wordCount,
          contentExcerpt: data.contentExcerpt ?? null,
          schemaTypes: data.schemaTypes ?? null,
          crawlError: data.crawlError,
          fetchedAt: data.fetchedAt,
          updatedAt: now,
        })
        .where(eq(competitorPages.id, page.id))
        .run();

      tx.delete(competitorPageSections)
        .where(eq(competitorPageSections.pageId, page.id))
        .run();
      for (const section of data.sections)
        tx.insert(competitorPageSections)
          .values({
            pageId: page.id,
            tag: section.tag,
            text: section.text,
            position: section.position,
            createdAt: data.fetchedAt ?? now,
          })
          .run();
    });
  }

  // --- Page classifications ---

  classifications(runId: number) {
    return this.db
      .select()
      .from(competitorPageClassifications)
      .where(eq(competitorPageClassifications.runId, runId))
      .all();
  }

  classificationByPageId(pageId: number) {
    return this.db
      .select()
      .from(competitorPageClassifications)
      .where(eq(competitorPageClassifications.pageId, pageId))
      .get();
  }

  upsertClassification(input: {
    runId: number;
    pageId: number;
    kind: Editable<PageKind>;
    intent: Editable<Intent | null>;
    confidence: number;
    method: 'rule' | 'ai';
    signals: string[];
    ambiguous: boolean;
  }) {
    const now = new Date().toISOString();
    this.db
      .insert(competitorPageClassifications)
      .values({ ...input, updatedAt: now })
      .onConflictDoUpdate({
        target: competitorPageClassifications.pageId,
        set: {
          kind: input.kind,
          intent: input.intent,
          confidence: input.confidence,
          method: input.method,
          signals: input.signals,
          ambiguous: input.ambiguous,
          updatedAt: now,
        },
      })
      .run();
    return this.classificationByPageId(input.pageId)!;
  }

  updateClassification(
    pageId: number,
    patch: {
      kind: Editable<PageKind>;
      intent: Editable<Intent | null>;
    },
  ) {
    this.db
      .update(competitorPageClassifications)
      .set({
        kind: patch.kind,
        intent: patch.intent,
        updatedAt: new Date().toISOString(),
      })
      .where(eq(competitorPageClassifications.pageId, pageId))
      .run();
    return this.classificationByPageId(pageId);
  }

  // --- Keyword candidates ---

  candidates(runId: number) {
    return this.db
      .select()
      .from(competitorKeywordCandidates)
      .where(eq(competitorKeywordCandidates.runId, runId))
      .all();
  }

  candidateById(id: number) {
    return this.db
      .select()
      .from(competitorKeywordCandidates)
      .where(eq(competitorKeywordCandidates.id, id))
      .get();
  }

  upsertCandidate(input: {
    runId: number;
    normalizedKey: string;
    keyword: Editable<string>;
    variants: string[];
    evidence: CandidateEvidence[];
    metrics: CandidateMetric[];
    intentHint: Intent | null;
    intent: Editable<Intent | null>;
    contentType: Editable<ContentType | null>;
    decision: Editable<CandidateDecision>;
  }) {
    const now = new Date().toISOString();
    this.db
      .insert(competitorKeywordCandidates)
      .values({
        ...input,
        consensus: null,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [
          competitorKeywordCandidates.runId,
          competitorKeywordCandidates.normalizedKey,
        ],
        set: {
          keyword: input.keyword,
          variants: input.variants,
          evidence: input.evidence,
          metrics: input.metrics,
          intentHint: input.intentHint,
          intent: input.intent,
          contentType: input.contentType,
          decision: input.decision,
          updatedAt: now,
        },
      })
      .run();
  }

  updateCandidate(
    id: number,
    patch: Partial<{
      keyword: Editable<string>;
      intent: Editable<Intent | null>;
      contentType: Editable<ContentType | null>;
      decision: Editable<CandidateDecision>;
    }>,
  ) {
    this.db
      .update(competitorKeywordCandidates)
      .set({ ...patch, updatedAt: new Date().toISOString() })
      .where(eq(competitorKeywordCandidates.id, id))
      .run();
    return this.candidateById(id);
  }

  updateCandidateConsensus(
    id: number,
    consensus: Consensus,
    aiDefaults: {
      intentAi: Intent | null;
      contentTypeAi: ContentType | null;
    },
  ) {
    const row = this.candidateById(id);
    if (!row) return;
    this.db
      .update(competitorKeywordCandidates)
      .set({
        consensus,
        intent: { ...row.intent, ai: aiDefaults.intentAi },
        contentType: { ...row.contentType, ai: aiDefaults.contentTypeAi },
        updatedAt: new Date().toISOString(),
      })
      .where(eq(competitorKeywordCandidates.id, id))
      .run();
  }

  // --- Multi-AI review rounds, calls, and candidate reviews ---

  createReviewRound(input: {
    runId: number;
    providers: { name: string; model: string }[];
    candidateCount: number;
    plannedCalls: number;
    startedBy: string;
  }): ReviewRoundDto {
    const now = new Date().toISOString();
    const row = this.db
      .insert(competitorReviewRounds)
      .values({
        runId: input.runId,
        status: 'queued',
        providers: input.providers,
        candidateCount: input.candidateCount,
        plannedCalls: input.plannedCalls,
        error: null,
        startedBy: input.startedBy,
        createdAt: now,
        finishedAt: null,
      })
      .returning()
      .get();
    return { ...row, calls: [] };
  }

  reviewRound(roundId: number): ReviewRoundDto | null {
    const row = this.db
      .select()
      .from(competitorReviewRounds)
      .where(eq(competitorReviewRounds.id, roundId))
      .get();
    if (!row) return null;
    const calls = this.db
      .select()
      .from(competitorReviewCalls)
      .where(eq(competitorReviewCalls.roundId, roundId))
      .all();
    return { ...row, calls };
  }

  latestReviewRound(runId: number): ReviewRoundDto | null {
    const row = this.db
      .select()
      .from(competitorReviewRounds)
      .where(eq(competitorReviewRounds.runId, runId))
      .orderBy(desc(competitorReviewRounds.id))
      .limit(1)
      .get();
    if (!row) return null;
    return this.reviewRound(row.id);
  }

  activeReviewRound(runId: number): ReviewRoundDto | null {
    const latest = this.latestReviewRound(runId);
    if (!latest) return null;
    return latest.status === 'queued' || latest.status === 'running'
      ? latest
      : null;
  }

  setReviewRoundStatus(roundId: number, status: ReviewRoundStatus): void {
    this.db
      .update(competitorReviewRounds)
      .set({ status })
      .where(eq(competitorReviewRounds.id, roundId))
      .run();
  }

  finishReviewRound(
    roundId: number,
    status: ReviewRoundStatus,
    error: string | null,
  ): void {
    this.db
      .update(competitorReviewRounds)
      .set({
        status,
        error,
        finishedAt: new Date().toISOString(),
      })
      .where(eq(competitorReviewRounds.id, roundId))
      .run();
  }

  addReviewCall(input: {
    roundId: number;
    provider: string;
    model: string;
    batch: number;
    status: 'ok' | 'failed' | 'invalid';
    validItems: number;
    invalidItems: number;
    error: string | null;
    promptVersion: string;
    startedAt: string;
    finishedAt: string | null;
  }) {
    this.db.insert(competitorReviewCalls).values(input).run();
  }

  upsertCandidateReview(input: {
    candidateId: number;
    roundId: number;
    provider: string;
    model: string;
    verdict: ReviewVerdict;
    productFit: FitLevel;
    businessFit: FitLevel;
    intent: Intent;
    contentType: ContentType;
    reason: string;
    evidenceIds: string[];
  }) {
    const now = new Date().toISOString();
    this.db
      .insert(competitorCandidateReviews)
      .values({ ...input, createdAt: now })
      .onConflictDoUpdate({
        target: [
          competitorCandidateReviews.candidateId,
          competitorCandidateReviews.roundId,
          competitorCandidateReviews.provider,
        ],
        set: {
          model: input.model,
          verdict: input.verdict,
          productFit: input.productFit,
          businessFit: input.businessFit,
          intent: input.intent,
          contentType: input.contentType,
          reason: input.reason,
          evidenceIds: input.evidenceIds,
          createdAt: now,
        },
      })
      .run();
  }

  reviewsForRound(roundId: number) {
    const rows = this.db
      .select()
      .from(competitorCandidateReviews)
      .where(eq(competitorCandidateReviews.roundId, roundId))
      .all();
    const byCandidate = new Map<number, typeof rows>();
    for (const r of rows) {
      const list = byCandidate.get(r.candidateId) ?? [];
      list.push(r);
      byCandidate.set(r.candidateId, list);
    }
    return byCandidate;
  }

  reviewsForCandidates(candidateIds: number[], roundId?: number) {
    if (candidateIds.length === 0)
      return new Map<
        number,
        (typeof competitorCandidateReviews.$inferSelect)[]
      >();
    const rows = this.db
      .select()
      .from(competitorCandidateReviews)
      .where(inArray(competitorCandidateReviews.candidateId, candidateIds))
      .all()
      .filter((r) => (roundId === undefined ? true : r.roundId === roundId));
    const byCandidate = new Map<number, typeof rows>();
    for (const r of rows) {
      const list = byCandidate.get(r.candidateId) ?? [];
      list.push(r);
      byCandidate.set(r.candidateId, list);
    }
    return byCandidate;
  }

  // --- Reference outline ---

  referenceOutline(runId: number) {
    return (
      this.db
        .select()
        .from(competitorReferenceOutlines)
        .where(eq(competitorReferenceOutlines.runId, runId))
        .get() ?? null
    );
  }

  saveReferenceOutline(input: {
    runId: number;
    roundId: number | null;
    outline: ReferenceOutlinePayload;
    model: string;
    promptVersion: string;
  }) {
    const now = new Date().toISOString();
    this.db
      .insert(competitorReferenceOutlines)
      .values({
        runId: input.runId,
        roundId: input.roundId,
        outline: input.outline,
        model: input.model,
        promptVersion: input.promptVersion,
        createdAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: competitorReferenceOutlines.runId,
        set: {
          roundId: input.roundId,
          outline: input.outline,
          model: input.model,
          promptVersion: input.promptVersion,
          updatedAt: now,
        },
      })
      .run();
    return this.referenceOutline(input.runId)!;
  }
}

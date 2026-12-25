import { Inject, Injectable } from '@nestjs/common';
import { CompetitorReadingSchema, type CompetitorReading } from '@seo/shared';
import type {
  CandidateDecision,
  CandidateEvidence,
  CandidateMetric,
  CompetitorDomainStatus,
  CompetitorInsight,
  CompetitorPageSource,
  CompetitorSitemapBucket,
  Consensus,
  ContentType,
  Editable,
  FitLevel,
  HupunaCoverage,
  Intent,
  PageKind,
  ReferenceOutlinePayload,
  ReviewRoundDto,
  ReviewRoundStatus,
  ReviewVerdict,
  SemanticKeywordItem,
} from '@seo/shared';
import type { ClientSession, Db, Filter, MongoClient } from 'mongodb';
import { nextId } from '../../core/db/counters';
import { fromDoc } from '../../core/db/ids';
import { MONGO, MONGO_CLIENT } from '../../core/db/mongo.module';
import {
  COMPETITOR,
  type CompetitorCandidateReviewDoc,
  type CompetitorCandidateReviewRow,
  type CompetitorComparisonDoc,
  type CompetitorDomainDoc,
  type CompetitorDomainKeywordDoc,
  type CompetitorDomainRow,
  type CompetitorInsightDoc,
  type CompetitorKeywordCandidateDoc,
  type CompetitorPageClassificationDoc,
  type CompetitorPageDoc,
  type CompetitorPageSectionDoc,
  type CompetitorReadingDoc,
  type CompetitorReferenceOutlineDoc,
  type CompetitorReviewCallDoc,
  type CompetitorReviewRoundDoc,
  type CompetitorRunDoc,
  type CompetitorSemanticKeywordsDoc,
} from './db/collections';

export type { CompetitorRunRow } from './db/collections';
import type { CompetitorRunRow } from './db/collections';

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

const noSign = (before: string) => [
  { aliveAt: { $exists: false } },
  { aliveAt: { $lt: before } },
];
const silentRun = (before: string): Filter<CompetitorRunDoc> => ({
  status: {
    $in: [
      'queued',
      'serp_loading',
      'sitemap_loading',
      'domain_loading',
      'crawling',
      'analyzing',
    ],
  },
  updatedAt: { $lt: before },
  $or: noSign(before),
});
const silentRound = (before: string): Filter<CompetitorReviewRoundDoc> => ({
  status: { $in: ['queued', 'running'] },
  createdAt: { $lt: before },
  $or: noSign(before),
});

@Injectable()
export class CompetitorRepo {
  constructor(
    @Inject(MONGO) private readonly db: Db,
    @Inject(MONGO_CLIENT) private readonly client: MongoClient,
  ) {}

  private async transaction(work: (session: ClientSession) => Promise<void>) {
    const session = this.client.startSession();
    try {
      await session.withTransaction(work);
    } finally {
      await session.endSession();
    }
  }

  async createRun(input: CreateCompetitorRunRow): Promise<CompetitorRunRow> {
    const now = new Date().toISOString();
    const doc: CompetitorRunDoc = {
      _id: await nextId(this.db, COMPETITOR.runs),
      ...input,
      researchMode:
        input.researchMode ??
        (input.clusterId === null ? 'keyword' : 'cluster'),
      notes: [],
      error: null,
      createdAt: now,
      updatedAt: now,
    };
    await this.db.collection<CompetitorRunDoc>(COMPETITOR.runs).insertOne(doc);
    return fromDoc(doc);
  }

  async runs(): Promise<CompetitorRunRow[]> {
    const docs = await this.db
      .collection<CompetitorRunDoc>(COMPETITOR.runs)
      .find()
      .sort({ createdAt: -1, _id: -1 })
      .toArray();
    return docs.map(fromDoc);
  }

  async runsPage(
    limit: number,
    offset: number,
    query?: string,
  ): Promise<{
    items: CompetitorRunRow[];
    total: number;
  }> {
    const collection = this.db.collection<CompetitorRunDoc>(COMPETITOR.runs);
    const search = query?.trim();
    const filter = search
      ? {
          focusKeyword: {
            $regex: search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
            $options: 'i',
          },
        }
      : {};
    const [docs, total] = await Promise.all([
      collection
        .find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(offset)
        .limit(limit)
        .toArray(),
      collection.countDocuments(filter),
    ]);
    return {
      items: docs.map(fromDoc),
      total,
    };
  }

  async run(id: number): Promise<CompetitorRunRow | undefined> {
    const doc = await this.db
      .collection<CompetitorRunDoc>(COMPETITOR.runs)
      .findOne({ _id: id });
    return doc ? fromDoc(doc) : undefined;
  }

  async serpUrls(runId: number): Promise<string[]> {
    const pages = await this.db
      .collection<CompetitorPageDoc>(COMPETITOR.pages)
      .find({ runId })
      .sort({ _id: 1 })
      .project<CompetitorPageDoc>({ url: 1 })
      .toArray();
    return pages.map((page) => page.url);
  }

  async setSelectedUrls(
    id: number,
    urls: string[],
  ): Promise<CompetitorRunRow | undefined> {
    await this.db.collection<CompetitorRunDoc>(COMPETITOR.runs).updateOne(
      { _id: id },
      {
        $set: {
          selectedUrls: urls,
          status: 'queued',
          error: null,
          updatedAt: new Date().toISOString(),
        },
      },
    );
    return this.run(id);
  }

  async setStatus(
    id: number,
    status: CompetitorRunRow['status'],
    error: string | null = null,
  ): Promise<CompetitorRunRow | undefined> {
    await this.db
      .collection<CompetitorRunDoc>(COMPETITOR.runs)
      .updateOne(
        { _id: id },
        { $set: { status, error, updatedAt: new Date().toISOString() } },
      );
    return this.run(id);
  }

  /** Sign of life of the job working on the run, and on its review round if that is the job. */
  async beat(runId: number, roundId?: number): Promise<void> {
    const alive = { $set: { aliveAt: new Date().toISOString() } };
    if (roundId === undefined)
      await this.db
        .collection<CompetitorRunDoc>(COMPETITOR.runs)
        .updateOne({ _id: runId }, alive);
    else
      await this.db
        .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
        .updateOne({ _id: roundId }, alive);
  }

  async silentRuns(before: string): Promise<number[]> {
    const docs = await this.db
      .collection<CompetitorRunDoc>(COMPETITOR.runs)
      .find(silentRun(before), { projection: { _id: 1 } })
      .toArray();
    return docs.map((doc) => doc._id);
  }

  async closeSilentRun(
    id: number,
    before: string,
    error: string,
  ): Promise<void> {
    await this.db.collection<CompetitorRunDoc>(COMPETITOR.runs).updateOne(
      { _id: id, ...silentRun(before) },
      {
        $set: {
          status: 'failed',
          error,
          updatedAt: new Date().toISOString(),
        },
      },
    );
  }

  async silentRounds(before: string): Promise<number[]> {
    const docs = await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .find(silentRound(before), { projection: { _id: 1 } })
      .toArray();
    return docs.map((doc) => doc._id);
  }

  async closeSilentRound(
    id: number,
    before: string,
    error: string,
  ): Promise<void> {
    await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .updateOne(
        { _id: id, ...silentRound(before) },
        {
          $set: {
            status: 'failed',
            error,
            finishedAt: new Date().toISOString(),
          },
        },
      );
  }

  async comparisonPages(runId: number) {
    const pages = await this.readablePages(runId);
    const result = [];
    for (const page of pages) {
      const sections = await this.db
        .collection<CompetitorPageSectionDoc>(COMPETITOR.pageSections)
        .find({ pageId: page.id })
        .sort({ position: 1, _id: 1 })
        .toArray();
      result.push({ ...page, sections: sections.map(fromDoc) });
    }
    return result;
  }

  /** Pages actually fetched without a crawl error; SERP-only rows are not evidence. */
  async readablePages(runId: number) {
    return (await this.pages(runId)).filter(
      (page) => Boolean(page.fetchedAt) && !page.crawlError,
    );
  }

  async saveComparison(
    runId: number,
    result: Record<string, unknown>,
  ): Promise<void> {
    const now = new Date().toISOString();
    await this.db
      .collection<CompetitorComparisonDoc>(COMPETITOR.comparisons)
      .updateOne(
        { runId },
        {
          $set: { result, method: 'rule-based', computedAt: now },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.comparisons),
            runId,
          },
        },
        { upsert: true },
      );
  }

  async saveInsight(input: {
    runId: number;
    ai: Record<string, unknown>;
    aiReason: string | null;
    promptVersion: string;
    model: string;
  }): Promise<void> {
    const now = new Date().toISOString();
    const ai = input.ai as CompetitorInsight;
    await this.db
      .collection<CompetitorInsightDoc>(COMPETITOR.insights)
      .updateOne(
        { runId: input.runId },
        {
          $set: {
            ai,
            aiReason: input.aiReason,
            promptVersion: input.promptVersion,
            model: input.model,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.insights),
            runId: input.runId,
            edited: null,
            editedBy: null,
            editedAt: null,
            createdAt: now,
          },
        },
        { upsert: true },
      );
  }

  async insight(runId: number) {
    const doc = await this.db
      .collection<CompetitorInsightDoc>(COMPETITOR.insights)
      .findOne({ runId });
    return doc ? fromDoc(doc) : undefined;
  }

  async comparison(runId: number) {
    const doc = await this.db
      .collection<CompetitorComparisonDoc>(COMPETITOR.comparisons)
      .findOne({ runId });
    return doc ? fromDoc(doc) : undefined;
  }

  async domainKeywords(runId: number) {
    const docs = await this.db
      .collection<CompetitorDomainKeywordDoc>(COMPETITOR.domainKeywords)
      .find({ runId })
      .sort({ rankGroup: 1, _id: 1 })
      .toArray();
    return docs.map(fromDoc);
  }

  async replaceDomainKeywords(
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
  ): Promise<void> {
    await this.transaction(async (session) => {
      const collection = this.db.collection<CompetitorDomainKeywordDoc>(
        COMPETITOR.domainKeywords,
      );
      await collection.deleteMany({ runId }, { session });
      for (const row of rows) {
        await collection.insertOne(
          {
            _id: await nextId(this.db, COMPETITOR.domainKeywords),
            runId,
            ...row,
          },
          { session },
        );
      }
    });
  }

  async addNote(id: number, line: string): Promise<void> {
    // The same page often fails again when a step is run again: one line says it.
    await this.db.collection<CompetitorRunDoc>(COMPETITOR.runs).updateOne(
      { _id: id },
      {
        $addToSet: { notes: line },
        $set: { updatedAt: new Date().toISOString() },
      },
    );
  }

  async replaceSerpPages(
    runId: number,
    pages: {
      url: string;
      domain: string;
      title: string | null;
      snippet: string | null;
      position: number | null;
    }[],
  ): Promise<void> {
    await this.transaction(async (session) => {
      const collection = this.db.collection<CompetitorPageDoc>(
        COMPETITOR.pages,
      );
      await collection.deleteMany({ runId }, { session });
      const now = new Date().toISOString();
      for (const page of pages) {
        await collection.insertOne(
          {
            _id: await nextId(this.db, COMPETITOR.pages),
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
            contentExcerpt: null,
            schemaTypes: null,
            crawlError: null,
            fetchedAt: null,
            source: 'serp',
            sitemapBucket: null,
            lastmod: null,
            relevanceScore: null,
            createdAt: now,
            updatedAt: now,
          },
          { session },
        );
      }
    });
  }

  /** Upsert discovered sub-pages (from sitemap.xml or internal links) without overwriting already-stored SERP pages. */
  async upsertDiscoveredPages(
    runId: number,
    pages: {
      url: string;
      domain: string;
      title: string | null;
      snippet: string | null;
      position: number | null;
      source: CompetitorPageSource;
      sitemapBucket: CompetitorSitemapBucket | null;
      lastmod: string | null;
      relevanceScore: number | null;
    }[],
  ): Promise<void> {
    if (pages.length === 0) return;
    const collection = this.db.collection<CompetitorPageDoc>(COMPETITOR.pages);
    const now = new Date().toISOString();
    for (const page of pages) {
      const existing = await collection.findOne({ runId, url: page.url });
      if (existing) {
        await collection.updateOne(
          { _id: existing._id },
          {
            $set: {
              sitemapBucket: existing.sitemapBucket ?? page.sitemapBucket,
              lastmod: existing.lastmod ?? page.lastmod,
              relevanceScore:
                existing.relevanceScore !== null &&
                existing.relevanceScore !== undefined
                  ? Math.max(existing.relevanceScore, page.relevanceScore ?? 0)
                  : page.relevanceScore,
              updatedAt: now,
            },
          },
        );
      } else {
        await collection.insertOne({
          _id: await nextId(this.db, COMPETITOR.pages),
          runId,
          url: page.url,
          domain: page.domain,
          title: page.title,
          metaDescription: null,
          snippet: page.snippet,
          position: page.position,
          pageType:
            page.sitemapBucket === 'blog'
              ? 'blog'
              : page.sitemapBucket === 'product'
                ? 'product'
                : page.sitemapBucket === 'category'
                  ? 'category'
                  : 'unknown',
          h1: null,
          httpStatus: null,
          wordCount: null,
          contentExcerpt: null,
          schemaTypes: null,
          crawlError: null,
          fetchedAt: null,
          source: page.source,
          sitemapBucket: page.sitemapBucket,
          lastmod: page.lastmod,
          relevanceScore: page.relevanceScore,
          createdAt: now,
          updatedAt: now,
        });
      }
    }
  }

  async domains(runId: number): Promise<CompetitorDomainRow[]> {
    const docs = await this.db
      .collection<CompetitorDomainDoc>(COMPETITOR.domains)
      .find({ runId })
      .sort({ serpPosition: 1, matchedSubpageCount: -1, _id: 1 })
      .toArray();
    return docs.map(fromDoc);
  }

  async upsertDomain(input: {
    runId: number;
    domain: string;
    serpPosition: number | null;
    serpUrl: string | null;
    sitemapStatus: CompetitorDomainStatus;
    sitemapUrl: string | null;
    totalSitemapUrls: number;
    matchedSubpageCount: number;
    crawledSubpageCount: number;
    note: string | null;
  }): Promise<CompetitorDomainRow> {
    const now = new Date().toISOString();
    await this.db.collection<CompetitorDomainDoc>(COMPETITOR.domains).updateOne(
      { runId: input.runId, domain: input.domain },
      {
        $set: {
          serpPosition: input.serpPosition,
          serpUrl: input.serpUrl,
          sitemapStatus: input.sitemapStatus,
          sitemapUrl: input.sitemapUrl,
          totalSitemapUrls: input.totalSitemapUrls,
          matchedSubpageCount: input.matchedSubpageCount,
          crawledSubpageCount: input.crawledSubpageCount,
          note: input.note,
          updatedAt: now,
        },
        $setOnInsert: {
          _id: await nextId(this.db, COMPETITOR.domains),
          runId: input.runId,
          domain: input.domain,
          createdAt: now,
        },
      },
      { upsert: true },
    );
    const saved = await this.db
      .collection<CompetitorDomainDoc>(COMPETITOR.domains)
      .findOne({ runId: input.runId, domain: input.domain });
    return fromDoc(saved!);
  }

  async refreshDomainCrawlCounts(runId: number): Promise<void> {
    const pages = await this.pages(runId);
    const crawledByDomain = new Map<string, number>();
    const totalByDomain = new Map<string, number>();
    for (const p of pages) {
      totalByDomain.set(p.domain, (totalByDomain.get(p.domain) ?? 0) + 1);
      if (p.fetchedAt && !p.crawlError) {
        crawledByDomain.set(p.domain, (crawledByDomain.get(p.domain) ?? 0) + 1);
      }
    }
    const domains = await this.domains(runId);
    const now = new Date().toISOString();
    for (const d of domains) {
      await this.db
        .collection<CompetitorDomainDoc>(COMPETITOR.domains)
        .updateOne(
          { _id: d.id },
          {
            $set: {
              matchedSubpageCount: totalByDomain.get(d.domain) ?? 0,
              crawledSubpageCount: crawledByDomain.get(d.domain) ?? 0,
              updatedAt: now,
            },
          },
        );
    }
  }

  /** Deletes specific pages (e.g. off-topic sitemap false positives confirmed after crawl) along with their sections and classifications. */
  async deletePagesByIds(runId: number, pageIds: number[]): Promise<number> {
    if (pageIds.length === 0) return 0;
    await this.transaction(async (session) => {
      await this.db
        .collection<CompetitorPageDoc>(COMPETITOR.pages)
        .deleteMany({ runId, _id: { $in: pageIds } }, { session });
      await this.db
        .collection<CompetitorPageSectionDoc>(COMPETITOR.pageSections)
        .deleteMany({ pageId: { $in: pageIds } }, { session });
      await this.db
        .collection<CompetitorPageClassificationDoc>(
          COMPETITOR.pageClassifications,
        )
        .deleteMany({ pageId: { $in: pageIds } }, { session });
    });
    await this.refreshDomainCrawlCounts(runId);
    return pageIds.length;
  }

  async page(runId: number, url: string) {
    const doc = await this.db
      .collection<CompetitorPageDoc>(COMPETITOR.pages)
      .findOne({ runId, url });
    return doc ? fromDoc(doc) : undefined;
  }

  async pages(runId: number) {
    const docs = await this.db
      .collection<CompetitorPageDoc>(COMPETITOR.pages)
      .find({ runId })
      .toArray();
    return docs.map(fromDoc);
  }

  async sections(runId: number) {
    const pages = await this.pages(runId);
    if (pages.length === 0) return [];
    const pageIds = pages.map((page) => page.id);
    const docs = await this.db
      .collection<CompetitorPageSectionDoc>(COMPETITOR.pageSections)
      .find({ pageId: { $in: pageIds } })
      .sort({ position: 1, _id: 1 })
      .toArray();
    return docs.map(fromDoc);
  }

  async lostEditableData(runId: number): Promise<number> {
    const insight = await this.insight(runId);
    const editedClassifications = (await this.classifications(runId)).filter(
      (c) => c.kind.edited !== null || c.intent.edited !== null,
    ).length;
    const editedCandidates = (await this.candidates(runId)).filter(
      (c) =>
        c.keyword.edited !== null ||
        c.intent.edited !== null ||
        c.contentType.edited !== null ||
        c.decision.edited !== null,
    ).length;
    return (insight?.edited ? 1 : 0) + editedClassifications + editedCandidates;
  }

  async prepareRerun(runId: number): Promise<void> {
    await this.transaction(async (session) => {
      await this.db
        .collection(COMPETITOR.readings)
        .deleteMany({ runId }, { session });
      const pages = await this.db
        .collection<CompetitorPageDoc>(COMPETITOR.pages)
        .find({ runId }, { session })
        .toArray();
      if (pages.length > 0) {
        await this.db
          .collection<CompetitorPageSectionDoc>(COMPETITOR.pageSections)
          .deleteMany(
            { pageId: { $in: pages.map((page) => page._id) } },
            { session },
          );
      }
      await this.db
        .collection<CompetitorPageClassificationDoc>(
          COMPETITOR.pageClassifications,
        )
        .deleteMany({ runId }, { session });
      const candidates = await this.db
        .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
        .find({ runId }, { session })
        .toArray();
      if (candidates.length > 0) {
        await this.db.collection(COMPETITOR.candidateReviews).deleteMany(
          {
            candidateId: {
              $in: candidates.map((candidate) => candidate._id),
            },
          },
          { session },
        );
      }
      await this.db
        .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
        .deleteMany({ runId }, { session });
      const rounds = await this.db
        .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
        .find({ runId }, { session })
        .toArray();
      if (rounds.length > 0) {
        await this.db
          .collection(COMPETITOR.reviewCalls)
          .deleteMany(
            { roundId: { $in: rounds.map((round) => round._id) } },
            { session },
          );
      }
      await this.db
        .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.referenceOutlines)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.pages)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.comparisons)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.domainKeywords)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.domains)
        .deleteMany({ runId }, { session });
      await this.db
        .collection(COMPETITOR.insights)
        .deleteMany({ runId }, { session });
      await this.db.collection<CompetitorRunDoc>(COMPETITOR.runs).updateOne(
        { _id: runId },
        {
          $set: {
            status: 'awaiting_selection',
            selectedUrls: [],
            error: null,
            notes: [],
            updatedAt: new Date().toISOString(),
          },
        },
        { session },
      );
    });
  }

  async saveCrawl(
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
      contentText?: string | null;
      publishedAt?: string | null;
      schemaTypes?: string[];
      crawlError: string | null;
      fetchedAt: string | null;
      sections: { tag: 'h1' | 'h2' | 'h3'; text: string; position: number }[];
    },
  ): Promise<void> {
    await this.transaction(async (session) => {
      const pages = this.db.collection<CompetitorPageDoc>(COMPETITOR.pages);
      const page = await pages.findOne({ runId, url }, { session });
      if (!page) return;

      const now = new Date().toISOString();
      await pages.updateOne(
        { _id: page._id },
        {
          $set: {
            title: data.title,
            metaDescription: data.metaDescription,
            h1: data.h1,
            pageType: data.pageType,
            httpStatus: data.httpStatus,
            wordCount: data.wordCount,
            contentExcerpt: data.contentExcerpt ?? null,
            contentText: data.contentText ?? null,
            publishedAt: data.publishedAt ?? null,
            schemaTypes: data.schemaTypes ?? null,
            crawlError: data.crawlError,
            fetchedAt: data.fetchedAt,
            updatedAt: now,
          },
        },
        { session },
      );

      const sections = this.db.collection<CompetitorPageSectionDoc>(
        COMPETITOR.pageSections,
      );
      await sections.deleteMany({ pageId: page._id }, { session });
      for (const section of data.sections) {
        await sections.insertOne(
          {
            _id: await nextId(this.db, COMPETITOR.pageSections),
            pageId: page._id,
            tag: section.tag,
            text: section.text,
            position: section.position,
            createdAt: data.fetchedAt ?? now,
          },
          { session },
        );
      }
    });
  }

  // --- Page classifications ---

  async classifications(runId: number) {
    const docs = await this.db
      .collection<CompetitorPageClassificationDoc>(
        COMPETITOR.pageClassifications,
      )
      .find({ runId })
      .toArray();
    return docs.map(fromDoc);
  }

  async classificationByPageId(pageId: number) {
    const doc = await this.db
      .collection<CompetitorPageClassificationDoc>(
        COMPETITOR.pageClassifications,
      )
      .findOne({ pageId });
    return doc ? fromDoc(doc) : undefined;
  }

  async upsertClassification(input: {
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
    await this.db
      .collection<CompetitorPageClassificationDoc>(
        COMPETITOR.pageClassifications,
      )
      .updateOne(
        { pageId: input.pageId },
        {
          $set: { ...input, updatedAt: now },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.pageClassifications),
          },
        },
        { upsert: true },
      );
    return (await this.classificationByPageId(input.pageId))!;
  }

  async updateClassification(
    pageId: number,
    patch: {
      kind: Editable<PageKind>;
      intent: Editable<Intent | null>;
    },
  ) {
    await this.db
      .collection<CompetitorPageClassificationDoc>(
        COMPETITOR.pageClassifications,
      )
      .updateOne(
        { pageId },
        {
          $set: {
            kind: patch.kind,
            intent: patch.intent,
            updatedAt: new Date().toISOString(),
          },
        },
      );
    return this.classificationByPageId(pageId);
  }

  // --- Keyword candidates ---

  async candidates(runId: number) {
    const docs = await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .find({ runId })
      .toArray();
    return docs.map(fromDoc);
  }

  async candidateById(id: number) {
    const doc = await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .findOne({ _id: id });
    return doc ? fromDoc(doc) : undefined;
  }

  async upsertCandidate(input: {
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
    hupunaCoverage?: HupunaCoverage | null;
  }) {
    const now = new Date().toISOString();
    await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .updateOne(
        { runId: input.runId, normalizedKey: input.normalizedKey },
        {
          $set: {
            keyword: input.keyword,
            variants: input.variants,
            evidence: input.evidence,
            metrics: input.metrics,
            intentHint: input.intentHint,
            intent: input.intent,
            contentType: input.contentType,
            decision: input.decision,
            ...(input.hupunaCoverage !== undefined
              ? { hupunaCoverage: input.hupunaCoverage }
              : {}),
            updatedAt: now,
          },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.keywordCandidates),
            runId: input.runId,
            normalizedKey: input.normalizedKey,
            consensus: null,
            createdAt: now,
          },
        },
        { upsert: true },
      );
  }

  /** Removes previously extracted candidates no longer produced by the extractor,
   * while preserving manual keywords and any candidate edited/decided by a user. */
  async deleteStaleUneditedCandidates(
    runId: number,
    keepNormalizedKeys: string[],
  ): Promise<number> {
    const col = this.db.collection<CompetitorKeywordCandidateDoc>(
      COMPETITOR.keywordCandidates,
    );
    const stale = await col
      .find({
        runId,
        normalizedKey: { $nin: keepNormalizedKeys },
        'decision.edited': null,
        'keyword.edited': null,
        'intent.edited': null,
        'contentType.edited': null,
        'evidence.source': { $ne: 'manual' },
      })
      .project<{ _id: number }>({ _id: 1 })
      .toArray();
    if (stale.length === 0) return 0;
    const staleIds = stale.map((d) => d._id);
    await col.deleteMany({ _id: { $in: staleIds } });
    await this.db
      .collection<CompetitorCandidateReviewDoc>(COMPETITOR.candidateReviews)
      .deleteMany({ candidateId: { $in: staleIds } });
    return staleIds.length;
  }

  async updateCandidate(
    id: number,
    patch: Partial<{
      keyword: Editable<string>;
      intent: Editable<Intent | null>;
      contentType: Editable<ContentType | null>;
      decision: Editable<CandidateDecision>;
    }>,
  ) {
    await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .updateOne(
        { _id: id },
        { $set: { ...patch, updatedAt: new Date().toISOString() } },
      );
    return this.candidateById(id);
  }

  async updateCandidateConsensus(
    id: number,
    consensus: Consensus,
    aiDefaults: {
      intentAi: Intent | null;
      contentTypeAi: ContentType | null;
    },
  ) {
    const row = await this.candidateById(id);
    if (!row) return;
    await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .updateOne(
        { _id: id },
        {
          $set: {
            consensus,
            intent: { ...row.intent, ai: aiDefaults.intentAi },
            contentType: { ...row.contentType, ai: aiDefaults.contentTypeAi },
            updatedAt: new Date().toISOString(),
          },
        },
      );
  }

  // --- Multi-AI review rounds, calls, and candidate reviews ---

  async createReviewRound(input: {
    runId: number;
    providers: { name: string; model: string }[];
    candidateCount: number;
    plannedCalls: number;
    startedBy: string;
  }): Promise<ReviewRoundDto> {
    const now = new Date().toISOString();
    const doc: CompetitorReviewRoundDoc = {
      _id: await nextId(this.db, COMPETITOR.reviewRounds),
      runId: input.runId,
      status: 'queued',
      providers: input.providers,
      candidateCount: input.candidateCount,
      plannedCalls: input.plannedCalls,
      error: null,
      startedBy: input.startedBy,
      createdAt: now,
      finishedAt: null,
    };
    await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .insertOne(doc);
    return { ...fromDoc(doc), calls: [] };
  }

  async reviewRound(roundId: number): Promise<ReviewRoundDto | null> {
    const row = await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .findOne({ _id: roundId });
    if (!row) return null;
    const calls = await this.db
      .collection<CompetitorReviewCallDoc>(COMPETITOR.reviewCalls)
      .find({ roundId })
      .toArray();
    return { ...fromDoc(row), calls: calls.map(fromDoc) };
  }

  async latestReviewRound(runId: number): Promise<ReviewRoundDto | null> {
    const row = await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .find({ runId })
      .sort({ _id: -1 })
      .limit(1)
      .next();
    if (!row) return null;
    return this.reviewRound(row._id);
  }

  async activeReviewRound(runId: number): Promise<ReviewRoundDto | null> {
    const latest = await this.latestReviewRound(runId);
    if (!latest) return null;
    return latest.status === 'queued' || latest.status === 'running'
      ? latest
      : null;
  }

  async setReviewRoundStatus(
    roundId: number,
    status: ReviewRoundStatus,
  ): Promise<void> {
    await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .updateOne({ _id: roundId }, { $set: { status } });
  }

  async finishReviewRound(
    roundId: number,
    status: ReviewRoundStatus,
    error: string | null,
  ): Promise<void> {
    await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .updateOne(
        { _id: roundId },
        {
          $set: {
            status,
            error,
            finishedAt: new Date().toISOString(),
          },
        },
      );
  }

  async addReviewCall(input: {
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
    await this.db
      .collection<CompetitorReviewCallDoc>(COMPETITOR.reviewCalls)
      .insertOne({
        _id: await nextId(this.db, COMPETITOR.reviewCalls),
        ...input,
      });
  }

  async upsertCandidateReview(input: {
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
    await this.db
      .collection<CompetitorCandidateReviewDoc>(COMPETITOR.candidateReviews)
      .updateOne(
        {
          candidateId: input.candidateId,
          roundId: input.roundId,
          provider: input.provider,
        },
        {
          $set: {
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
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.candidateReviews),
            candidateId: input.candidateId,
            roundId: input.roundId,
            provider: input.provider,
          },
        },
        { upsert: true },
      );
  }

  async reviewsForRound(roundId: number) {
    const rows = (
      await this.db
        .collection<CompetitorCandidateReviewDoc>(COMPETITOR.candidateReviews)
        .find({ roundId })
        .toArray()
    ).map(fromDoc);
    const byCandidate = new Map<number, CompetitorCandidateReviewRow[]>();
    for (const row of rows) {
      const list = byCandidate.get(row.candidateId) ?? [];
      list.push(row);
      byCandidate.set(row.candidateId, list);
    }
    return byCandidate;
  }

  async reviewsForCandidates(candidateIds: number[], roundId?: number) {
    if (candidateIds.length === 0)
      return new Map<number, CompetitorCandidateReviewRow[]>();
    const rows = (
      await this.db
        .collection<CompetitorCandidateReviewDoc>(COMPETITOR.candidateReviews)
        .find({
          candidateId: { $in: candidateIds },
          ...(roundId === undefined ? {} : { roundId }),
        })
        .toArray()
    ).map(fromDoc);
    const byCandidate = new Map<number, CompetitorCandidateReviewRow[]>();
    for (const row of rows) {
      const list = byCandidate.get(row.candidateId) ?? [];
      list.push(row);
      byCandidate.set(row.candidateId, list);
    }
    return byCandidate;
  }

  // --- Reference outline ---

  async referenceOutline(runId: number) {
    const doc = await this.db
      .collection<CompetitorReferenceOutlineDoc>(COMPETITOR.referenceOutlines)
      .findOne({ runId });
    return doc ? fromDoc(doc) : null;
  }

  async saveReferenceOutline(input: {
    runId: number;
    roundId: number | null;
    outline: ReferenceOutlinePayload;
    model: string;
    promptVersion: string;
  }) {
    const now = new Date().toISOString();
    await this.db
      .collection<CompetitorReferenceOutlineDoc>(COMPETITOR.referenceOutlines)
      .updateOne(
        { runId: input.runId },
        {
          $set: {
            roundId: input.roundId,
            outline: input.outline,
            model: input.model,
            promptVersion: input.promptVersion,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.referenceOutlines),
            runId: input.runId,
            createdAt: now,
          },
        },
        { upsert: true },
      );
    return (await this.referenceOutline(input.runId))!;
  }

  // --- Semantic & LSI keywords ---

  /** The full reading of the ranking pages, null while the run has none. */
  async reading(runId: number): Promise<CompetitorReading | null> {
    const doc = await this.db
      .collection<CompetitorReadingDoc>(COMPETITOR.readings)
      .findOne({ runId }, { projection: { _id: 0 } });
    return doc ? CompetitorReadingSchema.parse(doc) : null;
  }

  async saveReading(reading: CompetitorReading): Promise<CompetitorReading> {
    const { runId, ...rest } = CompetitorReadingSchema.parse(reading);
    await this.db
      .collection<CompetitorReadingDoc>(COMPETITOR.readings)
      .updateOne(
        { runId },
        {
          $set: rest,
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.readings),
            runId,
          },
        },
        { upsert: true },
      );
    return (await this.reading(runId))!;
  }

  async semanticKeywords(runId: number) {
    const doc = await this.db
      .collection<CompetitorSemanticKeywordsDoc>(COMPETITOR.semanticKeywords)
      .findOne({ runId });
    if (!doc) return null;
    return {
      runId: doc.runId,
      items: doc.items,
      model: doc.model,
      updatedAt: doc.updatedAt,
    };
  }

  async saveSemanticKeywords(input: {
    runId: number;
    items: SemanticKeywordItem[];
    model: string | null;
  }) {
    const now = new Date().toISOString();
    await this.db
      .collection<CompetitorSemanticKeywordsDoc>(COMPETITOR.semanticKeywords)
      .updateOne(
        { runId: input.runId },
        {
          $set: {
            items: input.items,
            model: input.model,
            updatedAt: now,
          },
          $setOnInsert: {
            _id: await nextId(this.db, COMPETITOR.semanticKeywords),
            runId: input.runId,
          },
        },
        { upsert: true },
      );
    return (await this.semanticKeywords(input.runId))!;
  }

  /** Xóa toàn bộ dữ liệu liên quan đến 1 lượt nghiên cứu đối thủ trên tất cả các collection. */
  async deleteRun(runId: number): Promise<boolean> {
    const pages = await this.db
      .collection<CompetitorPageDoc>(COMPETITOR.pages)
      .find({ runId }, { projection: { _id: 1 } })
      .toArray();
    const pageIds = pages.map((p) => p._id);

    const rounds = await this.db
      .collection<CompetitorReviewRoundDoc>(COMPETITOR.reviewRounds)
      .find({ runId }, { projection: { _id: 1 } })
      .toArray();
    const roundIds = rounds.map((r) => r._id);

    const candidates = await this.db
      .collection<CompetitorKeywordCandidateDoc>(COMPETITOR.keywordCandidates)
      .find({ runId }, { projection: { _id: 1 } })
      .toArray();
    const candidateIds = candidates.map((c) => c._id);

    if (pageIds.length > 0) {
      await this.db
        .collection(COMPETITOR.pageSections)
        .deleteMany({ pageId: { $in: pageIds } });
    }
    if (roundIds.length > 0) {
      await this.db
        .collection(COMPETITOR.reviewCalls)
        .deleteMany({ roundId: { $in: roundIds } });
      await this.db
        .collection(COMPETITOR.candidateReviews)
        .deleteMany({ roundId: { $in: roundIds } });
    }
    if (candidateIds.length > 0) {
      await this.db
        .collection(COMPETITOR.candidateReviews)
        .deleteMany({ candidateId: { $in: candidateIds } });
    }

    await Promise.all([
      this.db.collection(COMPETITOR.domains).deleteMany({ runId }),
      this.db.collection(COMPETITOR.domainKeywords).deleteMany({ runId }),
      this.db.collection(COMPETITOR.pages).deleteMany({ runId }),
      this.db.collection(COMPETITOR.pageClassifications).deleteMany({ runId }),
      this.db.collection(COMPETITOR.keywordCandidates).deleteMany({ runId }),
      this.db.collection(COMPETITOR.reviewRounds).deleteMany({ runId }),
      this.db.collection(COMPETITOR.referenceOutlines).deleteMany({ runId }),
      this.db.collection(COMPETITOR.semanticKeywords).deleteMany({ runId }),
      this.db.collection(COMPETITOR.readings).deleteMany({ runId }),
      this.db.collection(COMPETITOR.comparisons).deleteMany({ runId }),
      this.db.collection(COMPETITOR.insights).deleteMany({ runId }),
    ]);

    const res = await this.db
      .collection<CompetitorRunDoc>(COMPETITOR.runs)
      .deleteOne({ _id: runId });
    return res.deletedCount > 0;
  }
}

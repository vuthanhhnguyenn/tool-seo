// Tables of competitor research. Only this module's owner edits this file.
import type {
  CandidateDecision,
  CandidateEvidence,
  CandidateMetric,
  CompetitorInsight,
  CompetitorPageType,
  CompetitorResearchMode,
  CompetitorRunStatus,
  Consensus,
  ContentType,
  Editable,
  FitLevel,
  Intent,
  PageKind,
  ReferenceOutlinePayload,
  ReviewRoundStatus,
  ReviewVerdict,
} from '@seo/shared';
import {
  index,
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const competitorRuns = sqliteTable(
  'competitor_runs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clusterId: integer('cluster_id'),
    researchMode: text('research_mode')
      .$type<CompetitorResearchMode>()
      .notNull()
      .default('cluster'),
    clusterName: text('cluster_name').notNull(),
    intent: text('intent').$type<Intent | null>(),
    focusKeyword: text('focus_keyword').notNull(),
    secondaryKeywords: text('secondary_keywords', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    status: text('status').$type<CompetitorRunStatus>().notNull(),
    selectedUrls: text('selected_urls', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    notes: text('notes', { mode: 'json' }).$type<string[]>().notNull(),
    error: text('error'),
    startedBy: text('started_by').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('competitor_runs_cluster_id_idx').on(table.clusterId),
    index('competitor_runs_status_idx').on(table.status),
    index('competitor_runs_created_at_idx').on(table.createdAt),
  ],
);

export const competitorDomainKeywords = sqliteTable(
  'competitor_domain_keywords',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    keyword: text('keyword').notNull(),
    rankGroup: integer('rank_group').notNull(),
    rankAbsolute: integer('rank_absolute'),
    searchVolume: integer('search_volume'),
    url: text('url').notNull(),
    title: text('title'),
    provider: text('provider').$type<'dataforseo'>().notNull(),
    locationName: text('location_name').notNull(),
    languageName: text('language_name').notNull(),
    fetchedAt: text('fetched_at').notNull(),
  },
  (table) => [
    index('competitor_domain_keywords_run_id_idx').on(table.runId),
    index('competitor_domain_keywords_keyword_idx').on(table.keyword),
    uniqueIndex('competitor_domain_keywords_run_keyword_url_idx').on(
      table.runId,
      table.keyword,
      table.url,
    ),
  ],
);

export const competitorPages = sqliteTable(
  'competitor_pages',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    domain: text('domain').notNull(),
    title: text('title'),
    metaDescription: text('meta_description'),
    snippet: text('snippet'),
    position: integer('position'),
    h1: text('h1'),
    pageType: text('page_type').$type<CompetitorPageType>().notNull(),
    httpStatus: integer('http_status'),
    wordCount: integer('word_count'),
    contentExcerpt: text('content_excerpt'),
    schemaTypes: text('schema_types', { mode: 'json' }).$type<string[]>(),
    crawlError: text('crawl_error'),
    fetchedAt: text('fetched_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('competitor_pages_run_id_idx').on(table.runId),
    index('competitor_pages_domain_idx').on(table.domain),
    index('competitor_pages_url_idx').on(table.url),
    uniqueIndex('competitor_pages_run_url_idx').on(table.runId, table.url),
  ],
);

export const competitorPageSections = sqliteTable(
  'competitor_page_sections',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    pageId: integer('page_id')
      .notNull()
      .references(() => competitorPages.id, { onDelete: 'cascade' }),
    tag: text('tag').$type<'h1' | 'h2' | 'h3'>().notNull(),
    text: text('text').notNull(),
    position: integer('position').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('competitor_page_sections_page_id_idx').on(table.pageId),
    index('competitor_page_sections_tag_idx').on(table.tag),
  ],
);

export const competitorInsights = sqliteTable(
  'competitor_insights',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    ai: text('ai', { mode: 'json' }).$type<CompetitorInsight>().notNull(),
    aiReason: text('ai_reason'),
    edited: text('edited', { mode: 'json' }).$type<CompetitorInsight | null>(),
    editedBy: text('edited_by'),
    editedAt: text('edited_at'),
    promptVersion: text('prompt_version').notNull(),
    model: text('model').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('competitor_insights_run_id_idx').on(table.runId),
    index('competitor_insights_created_at_idx').on(table.createdAt),
    uniqueIndex('competitor_insights_run_id_unique').on(table.runId),
  ],
);

export const competitorComparisons = sqliteTable(
  'competitor_comparisons',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    result: text('result', { mode: 'json' })
      .$type<Record<string, unknown>>()
      .notNull(),
    method: text('method').$type<'rule-based'>().notNull(),
    computedAt: text('computed_at').notNull(),
  },
  (table) => [
    index('competitor_comparisons_run_id_idx').on(table.runId),
    uniqueIndex('competitor_comparisons_run_id_unique').on(table.runId),
  ],
);

export const competitorPageClassifications = sqliteTable(
  'competitor_page_classifications',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    pageId: integer('page_id')
      .notNull()
      .references(() => competitorPages.id, { onDelete: 'cascade' }),
    kind: text('kind', { mode: 'json' }).$type<Editable<PageKind>>().notNull(),
    intent: text('intent', { mode: 'json' })
      .$type<Editable<Intent | null>>()
      .notNull(),
    confidence: real('confidence').notNull(),
    method: text('method').$type<'rule' | 'ai'>().notNull(),
    signals: text('signals', { mode: 'json' }).$type<string[]>().notNull(),
    ambiguous: integer('ambiguous', { mode: 'boolean' }).notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('competitor_page_classifications_run_id_idx').on(table.runId),
    uniqueIndex('competitor_page_classifications_page_id_unique').on(
      table.pageId,
    ),
  ],
);

export const competitorKeywordCandidates = sqliteTable(
  'competitor_keyword_candidates',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    keyword: text('keyword', { mode: 'json' })
      .$type<Editable<string>>()
      .notNull(),
    normalizedKey: text('normalized_key').notNull(),
    variants: text('variants', { mode: 'json' }).$type<string[]>().notNull(),
    evidence: text('evidence', { mode: 'json' })
      .$type<CandidateEvidence[]>()
      .notNull(),
    metrics: text('metrics', { mode: 'json' })
      .$type<CandidateMetric[]>()
      .notNull(),
    intentHint: text('intent_hint').$type<Intent | null>(),
    intent: text('intent', { mode: 'json' })
      .$type<Editable<Intent | null>>()
      .notNull(),
    contentType: text('content_type', { mode: 'json' })
      .$type<Editable<ContentType | null>>()
      .notNull(),
    decision: text('decision', { mode: 'json' })
      .$type<Editable<CandidateDecision>>()
      .notNull(),
    consensus: text('consensus', { mode: 'json' }).$type<Consensus | null>(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('competitor_keyword_candidates_run_id_idx').on(table.runId),
    uniqueIndex('competitor_keyword_candidates_run_key_unique').on(
      table.runId,
      table.normalizedKey,
    ),
  ],
);

export const competitorReviewRounds = sqliteTable(
  'competitor_review_rounds',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    status: text('status').$type<ReviewRoundStatus>().notNull(),
    providers: text('providers', { mode: 'json' })
      .$type<{ name: string; model: string }[]>()
      .notNull(),
    candidateCount: integer('candidate_count').notNull(),
    plannedCalls: integer('planned_calls').notNull(),
    error: text('error'),
    startedBy: text('started_by').notNull(),
    createdAt: text('created_at').notNull(),
    finishedAt: text('finished_at'),
  },
  (table) => [index('competitor_review_rounds_run_id_idx').on(table.runId)],
);

export const competitorReviewCalls = sqliteTable(
  'competitor_review_calls',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    roundId: integer('round_id')
      .notNull()
      .references(() => competitorReviewRounds.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    batch: integer('batch').notNull(),
    status: text('status').$type<'ok' | 'failed' | 'invalid'>().notNull(),
    validItems: integer('valid_items').notNull(),
    invalidItems: integer('invalid_items').notNull(),
    error: text('error'),
    promptVersion: text('prompt_version').notNull(),
    startedAt: text('started_at').notNull(),
    finishedAt: text('finished_at'),
  },
  (table) => [index('competitor_review_calls_round_id_idx').on(table.roundId)],
);

export const competitorCandidateReviews = sqliteTable(
  'competitor_candidate_reviews',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    candidateId: integer('candidate_id')
      .notNull()
      .references(() => competitorKeywordCandidates.id, {
        onDelete: 'cascade',
      }),
    roundId: integer('round_id')
      .notNull()
      .references(() => competitorReviewRounds.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull(),
    model: text('model').notNull(),
    verdict: text('verdict').$type<ReviewVerdict>().notNull(),
    productFit: text('product_fit').$type<FitLevel>().notNull(),
    businessFit: text('business_fit').$type<FitLevel>().notNull(),
    intent: text('intent').$type<Intent>().notNull(),
    contentType: text('content_type').$type<ContentType>().notNull(),
    reason: text('reason').notNull(),
    evidenceIds: text('evidence_ids', { mode: 'json' })
      .$type<string[]>()
      .notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('competitor_candidate_reviews_candidate_id_idx').on(
      table.candidateId,
    ),
    index('competitor_candidate_reviews_round_id_idx').on(table.roundId),
    uniqueIndex('competitor_candidate_reviews_unique').on(
      table.candidateId,
      table.roundId,
      table.provider,
    ),
  ],
);

export const competitorReferenceOutlines = sqliteTable(
  'competitor_reference_outlines',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    runId: integer('run_id')
      .notNull()
      .references(() => competitorRuns.id, { onDelete: 'cascade' }),
    roundId: integer('round_id').references(() => competitorReviewRounds.id, {
      onDelete: 'set null',
    }),
    outline: text('outline', { mode: 'json' })
      .$type<ReferenceOutlinePayload>()
      .notNull(),
    model: text('model').notNull(),
    promptVersion: text('prompt_version').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('competitor_reference_outlines_run_id_unique').on(table.runId),
  ],
);

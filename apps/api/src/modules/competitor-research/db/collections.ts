import type {
  CandidateDecision,
  CandidateEvidence,
  CandidateMetric,
  CompetitorDomainStatus,
  CompetitorInsight,
  CompetitorPageSource,
  CompetitorPageType,
  CompetitorReading,
  CompetitorResearchMode,
  CompetitorRunStatus,
  CompetitorSitemapBucket,
  Consensus,
  ContentType,
  Editable,
  FitLevel,
  HupunaCoverage,
  Intent,
  PageKind,
  ReferenceOutlinePayload,
  ReviewRoundStatus,
  ReviewVerdict,
  SemanticKeywordItem,
} from '@seo/shared';
import type { IndexSpec } from '../../../core/db/indexes';

export const COMPETITOR = {
  runs: 'competitor_runs',
  domains: 'competitor_domains',
  domainKeywords: 'competitor_domain_keywords',
  pages: 'competitor_pages',
  pageSections: 'competitor_page_sections',
  insights: 'competitor_insights',
  comparisons: 'competitor_comparisons',
  pageClassifications: 'competitor_page_classifications',
  keywordCandidates: 'competitor_keyword_candidates',
  reviewRounds: 'competitor_review_rounds',
  reviewCalls: 'competitor_review_calls',
  candidateReviews: 'competitor_candidate_reviews',
  referenceOutlines: 'competitor_reference_outlines',
  semanticKeywords: 'competitor_semantic_keywords',
  readings: 'competitor_readings',
} as const;

export type CompetitorRunDoc = {
  _id: number;
  clusterId: number | null;
  researchMode: CompetitorResearchMode;
  clusterName: string;
  intent: Intent | null;
  focusKeyword: string;
  secondaryKeywords: string[];
  status: CompetitorRunStatus;
  selectedUrls: string[];
  notes: string[];
  error: string | null;
  startedBy: string;
  createdAt: string;
  updatedAt: string;
  /** Last sign of life of the job working on the run. */
  aliveAt?: string;
};

export type CompetitorDomainDoc = {
  _id: number;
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
  createdAt: string;
  updatedAt: string;
};

export type CompetitorDomainKeywordDoc = {
  _id: number;
  runId: number;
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
};

export type CompetitorPageDoc = {
  _id: number;
  runId: number;
  url: string;
  domain: string;
  title: string | null;
  metaDescription: string | null;
  snippet: string | null;
  position: number | null;
  h1: string | null;
  pageType: CompetitorPageType;
  httpStatus: number | null;
  wordCount: number | null;
  contentExcerpt: string | null;
  /** The page in full with its headings, for the AI to read; never sent to the web app. */
  contentText?: string | null;
  publishedAt?: string | null;
  schemaTypes: string[] | null;
  crawlError: string | null;
  fetchedAt: string | null;
  source?: CompetitorPageSource;
  sitemapBucket?: CompetitorSitemapBucket | null;
  lastmod?: string | null;
  relevanceScore?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type CompetitorPageSectionDoc = {
  _id: number;
  pageId: number;
  tag: 'h1' | 'h2' | 'h3';
  text: string;
  position: number;
  createdAt: string;
};

export type CompetitorInsightDoc = {
  _id: number;
  runId: number;
  ai: CompetitorInsight;
  aiReason: string | null;
  edited: CompetitorInsight | null;
  editedBy: string | null;
  editedAt: string | null;
  promptVersion: string;
  model: string;
  createdAt: string;
  updatedAt: string;
};

export type CompetitorComparisonDoc = {
  _id: number;
  runId: number;
  result: Record<string, unknown>;
  method: 'rule-based';
  computedAt: string;
};

export type CompetitorPageClassificationDoc = {
  _id: number;
  runId: number;
  pageId: number;
  kind: Editable<PageKind>;
  intent: Editable<Intent | null>;
  confidence: number;
  method: 'rule' | 'ai';
  signals: string[];
  ambiguous: boolean;
  updatedAt: string;
};

export type CompetitorKeywordCandidateDoc = {
  _id: number;
  runId: number;
  keyword: Editable<string>;
  normalizedKey: string;
  variants: string[];
  evidence: CandidateEvidence[];
  metrics: CandidateMetric[];
  intentHint: Intent | null;
  intent: Editable<Intent | null>;
  contentType: Editable<ContentType | null>;
  decision: Editable<CandidateDecision>;
  consensus: Consensus | null;
  hupunaCoverage?: HupunaCoverage | null;
  createdAt: string;
  updatedAt: string;
};

export type CompetitorReviewRoundDoc = {
  _id: number;
  runId: number;
  status: ReviewRoundStatus;
  providers: { name: string; model: string }[];
  candidateCount: number;
  plannedCalls: number;
  error: string | null;
  startedBy: string;
  createdAt: string;
  finishedAt: string | null;
  aliveAt?: string;
};

export type CompetitorReviewCallDoc = {
  _id: number;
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
};

export type CompetitorCandidateReviewDoc = {
  _id: number;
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
  createdAt: string;
};

export type CompetitorReferenceOutlineDoc = {
  _id: number;
  runId: number;
  roundId: number | null;
  outline: ReferenceOutlinePayload;
  model: string;
  promptVersion: string;
  createdAt: string;
  updatedAt: string;
};

export type CompetitorSemanticKeywordsDoc = {
  _id: number;
  runId: number;
  items: SemanticKeywordItem[];
  model: string | null;
  updatedAt: string;
};

export type CompetitorReadingDoc = CompetitorReading & { _id: number };

type Row<T extends { _id: number }> = Omit<T, '_id'> & { id: number };

export type CompetitorRunRow = Row<CompetitorRunDoc>;
export type CompetitorDomainRow = Row<CompetitorDomainDoc>;
export type CompetitorDomainKeywordRow = Row<CompetitorDomainKeywordDoc>;
export type CompetitorPageRow = Row<CompetitorPageDoc>;
export type CompetitorPageSectionRow = Row<CompetitorPageSectionDoc>;
export type CompetitorInsightRow = Row<CompetitorInsightDoc>;
export type CompetitorComparisonRow = Row<CompetitorComparisonDoc>;
export type CompetitorPageClassificationRow =
  Row<CompetitorPageClassificationDoc>;
export type CompetitorKeywordCandidateRow = Row<CompetitorKeywordCandidateDoc>;
export type CompetitorReviewRoundRow = Row<CompetitorReviewRoundDoc>;
export type CompetitorReviewCallRow = Row<CompetitorReviewCallDoc>;
export type CompetitorCandidateReviewRow = Row<CompetitorCandidateReviewDoc>;
export type CompetitorReferenceOutlineRow = Row<CompetitorReferenceOutlineDoc>;

export const COMPETITOR_INDEXES: IndexSpec[] = [
  { collection: COMPETITOR.runs, key: { clusterId: 1 } },
  { collection: COMPETITOR.runs, key: { status: 1 } },
  { collection: COMPETITOR.runs, key: { createdAt: -1 } },
  { collection: COMPETITOR.domains, key: { runId: 1 } },
  {
    collection: COMPETITOR.domains,
    key: { runId: 1, domain: 1 },
    unique: true,
  },
  { collection: COMPETITOR.domainKeywords, key: { runId: 1 } },
  { collection: COMPETITOR.domainKeywords, key: { keyword: 1 } },
  {
    collection: COMPETITOR.domainKeywords,
    key: { runId: 1, keyword: 1, url: 1 },
    unique: true,
  },
  { collection: COMPETITOR.pages, key: { runId: 1 } },
  { collection: COMPETITOR.pages, key: { domain: 1 } },
  { collection: COMPETITOR.pages, key: { url: 1 } },
  {
    collection: COMPETITOR.pages,
    key: { runId: 1, url: 1 },
    unique: true,
  },
  { collection: COMPETITOR.pageSections, key: { pageId: 1 } },
  { collection: COMPETITOR.pageSections, key: { tag: 1 } },
  {
    collection: COMPETITOR.insights,
    key: { runId: 1 },
    unique: true,
  },
  { collection: COMPETITOR.insights, key: { createdAt: -1 } },
  {
    collection: COMPETITOR.comparisons,
    key: { runId: 1 },
    unique: true,
  },
  { collection: COMPETITOR.pageClassifications, key: { runId: 1 } },
  {
    collection: COMPETITOR.pageClassifications,
    key: { pageId: 1 },
    unique: true,
  },
  { collection: COMPETITOR.keywordCandidates, key: { runId: 1 } },
  {
    collection: COMPETITOR.keywordCandidates,
    key: { runId: 1, normalizedKey: 1 },
    unique: true,
  },
  { collection: COMPETITOR.reviewRounds, key: { runId: 1 } },
  { collection: COMPETITOR.reviewCalls, key: { roundId: 1 } },
  { collection: COMPETITOR.candidateReviews, key: { candidateId: 1 } },
  { collection: COMPETITOR.candidateReviews, key: { roundId: 1 } },
  {
    collection: COMPETITOR.candidateReviews,
    key: { candidateId: 1, roundId: 1, provider: 1 },
    unique: true,
  },
  {
    collection: COMPETITOR.referenceOutlines,
    key: { runId: 1 },
    unique: true,
  },
  {
    collection: COMPETITOR.readings,
    key: { runId: 1 },
    unique: true,
  },
  {
    collection: COMPETITOR.semanticKeywords,
    key: { runId: 1 },
    unique: true,
  },
];

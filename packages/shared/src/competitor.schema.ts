// Competitor research (steps 8-9). Only this module owner edits this file.
import { z } from "zod";
import { IntentSchema } from "./handoff.schema";

export const CompetitorRunStatusSchema = z.enum([
  "queued",
  "serp_loading",
  "sitemap_loading",
  "domain_loading",
  "awaiting_selection",
  "crawling",
  "analyzing",
  "done",
  "partial",
  "failed",
]);
export type CompetitorRunStatus = z.infer<typeof CompetitorRunStatusSchema>;

export const CompetitorResearchModeSchema = z.enum([
  "cluster",
  "keyword",
  "domain",
]);
export type CompetitorResearchMode = z.infer<
  typeof CompetitorResearchModeSchema
>;

export const CompetitorPageTypeSchema = z.enum([
  "blog",
  "product",
  "category",
  "marketplace",
  "other",
  "unknown",
]);
export type CompetitorPageType = z.infer<typeof CompetitorPageTypeSchema>;

export const CompetitorSectionTagSchema = z.enum(["h1", "h2", "h3"]);
export type CompetitorSectionTag = z.infer<typeof CompetitorSectionTagSchema>;

export const MAX_COMPETITOR_URLS_PER_RUN = 60;

export const CompetitorPageSourceSchema = z.enum([
  "serp",
  "sitemap",
  "internal_link",
]);
export type CompetitorPageSource = z.infer<typeof CompetitorPageSourceSchema>;

export const CompetitorSitemapBucketSchema = z.enum([
  "blog",
  "product",
  "category",
  "page",
  "other",
]);
export type CompetitorSitemapBucket = z.infer<
  typeof CompetitorSitemapBucketSchema
>;

export const CompetitorDomainStatusSchema = z.enum([
  "ok",
  "fallback",
  "empty",
  "blocked",
  "pending",
]);
export type CompetitorDomainStatus = z.infer<
  typeof CompetitorDomainStatusSchema
>;

export const CompetitorDomainSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  domain: z.string(),
  serpPosition: z.number().int().min(1).nullable(),
  serpUrl: z.string().nullable(),
  sitemapStatus: CompetitorDomainStatusSchema,
  sitemapUrl: z.string().nullable(),
  totalSitemapUrls: z.number().int().min(0),
  matchedSubpageCount: z.number().int().min(0),
  crawledSubpageCount: z.number().int().min(0),
  note: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompetitorDomainDto = z.infer<typeof CompetitorDomainSchema>;

export const AddCompetitorDomainSchema = z.object({
  domain: z.string().trim().min(3).max(255),
});
export type AddCompetitorDomain = z.infer<typeof AddCompetitorDomainSchema>;

export const CoverageStatusSchema = z.enum(["covered", "partial", "missing"]);
export type CoverageStatus = z.infer<typeof CoverageStatusSchema>;

export const HupunaCoverageSchema = z.object({
  covered: z.boolean(),
  status: CoverageStatusSchema.optional(),
  matchScore: z.number().int().min(0).max(100).optional(),
  matchedTitle: z.string().nullable(),
  matchedUrl: z.string().nullable(),
});
export type HupunaCoverage = z.infer<typeof HupunaCoverageSchema>;

export const CreateCompetitorRunSchema = z.object({
  clusterId: z.number().int().positive(),
  selectedUrls: z
    .array(z.string().url())
    .max(MAX_COMPETITOR_URLS_PER_RUN)
    .default([]),
});
export type CreateCompetitorRun = z.infer<typeof CreateCompetitorRunSchema>;

export const CreateDirectCompetitorRunSchema = z.object({
  query: z.string().trim().min(1).max(500),
  mode: z.enum(["keyword", "domain"]),
  /** Optional topic/keyword filter when running in `domain` (free sitemap) mode. */
  filterKeyword: z.string().trim().max(200).optional(),
  /** Secondary keywords picked together with the focus keyword (keyword mode). */
  secondaryKeywords: z
    .array(z.string().trim().min(1).max(200))
    .max(30)
    .default([]),
});
export type CreateDirectCompetitorRun = z.infer<
  typeof CreateDirectCompetitorRunSchema
>;

export const SelectCompetitorPagesSchema = z.object({
  urls: z.array(z.string().url()).min(1).max(MAX_COMPETITOR_URLS_PER_RUN),
});
export type SelectCompetitorPages = z.infer<typeof SelectCompetitorPagesSchema>;

export const RerunCompetitorAnalysisSchema = z.object({
  confirm: z.boolean().default(false),
});
export type RerunCompetitorAnalysis = z.infer<
  typeof RerunCompetitorAnalysisSchema
>;

export const CompetitorPaginationSchema = z.object({
  limit: z.number().int().min(1).max(100).default(20),
  offset: z.number().int().min(0).default(0),
});

export const CompetitorRunsResponseSchema = z.object({
  items: z.array(z.lazy(() => CompetitorRunSchema)),
  total: z.number().int().min(0),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().min(0),
});
export type CompetitorRunsResponse = z.infer<
  typeof CompetitorRunsResponseSchema
>;

export const CompetitorReportDetailSchema = z.object({
  run: z.lazy(() => CompetitorRunSchema),
  serpResults: z.array(z.lazy(() => SerpDiscoveryItemSchema)),
  domainKeywords: z.array(z.lazy(() => CompetitorDomainKeywordSchema)),
  pages: z.array(z.lazy(() => CompetitorPageSchema)),
  sections: z.array(z.lazy(() => CompetitorSectionSchema)),
  comparison: z.lazy(() => CompetitorComparisonSchema).nullable(),
  insight: z.lazy(() => CompetitorInsightDtoSchema).nullable(),
});
export type CompetitorReportDetail = z.infer<
  typeof CompetitorReportDetailSchema
>;

export const CompetitorOutlineHandoffSchema = z.object({
  clusterId: z.number().int().positive().nullable(),
  clusterName: z.string(),
  intent: IntentSchema.nullable(),
  focusKeyword: z.string(),
  secondaryKeywords: z.array(z.string()),
  mandatoryTopics: z.array(z.string()),
  missingTopics: z.array(z.string()),
  opportunities: z.array(z.string()),
  suggestedH2H3: z.array(z.string()),
  evidenceUrls: z.array(z.string().url()),
  priorities: z.array(
    z.object({
      topic: z.string(),
      priority: z.enum(["high", "medium", "low"]),
      reason: z.string(),
      evidenceUrls: z.array(z.string().url()),
    }),
  ),
  sources: z.array(
    z.object({
      url: z.string().url(),
      title: z.string().nullable(),
    }),
  ),
});
export type CompetitorOutlineHandoff = z.infer<
  typeof CompetitorOutlineHandoffSchema
>;

export const CompetitorRunSchema = z.object({
  id: z.number().int().positive(),
  clusterId: z.number().int().positive().nullable(),
  researchMode: CompetitorResearchModeSchema,
  clusterName: z.string(),
  intent: IntentSchema.nullable(),
  focusKeyword: z.string(),
  secondaryKeywords: z.array(z.string()),
  status: CompetitorRunStatusSchema,
  selectedUrls: z.array(z.string().url()),
  notes: z.array(z.string()),
  error: z.string().nullable(),
  startedBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompetitorRunDto = z.infer<typeof CompetitorRunSchema>;

export const CompetitorDomainKeywordSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  keyword: z.string().min(1),
  rankGroup: z.number().int().positive(),
  rankAbsolute: z.number().int().positive().nullable(),
  searchVolume: z.number().int().min(0).nullable(),
  url: z.string().url(),
  title: z.string().nullable(),
  provider: z.literal("dataforseo"),
  locationName: z.string(),
  languageName: z.string(),
  fetchedAt: z.string(),
});
export type CompetitorDomainKeyword = z.infer<
  typeof CompetitorDomainKeywordSchema
>;

export const CompetitorPageSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  url: z.string().url(),
  domain: z.string(),
  title: z.string().nullable(),
  metaDescription: z.string().nullable(),
  snippet: z.string().nullable(),
  position: z.number().int().min(0).nullable(),
  h1: z.string().nullable(),
  pageType: CompetitorPageTypeSchema,
  httpStatus: z.number().int().min(0).max(599).nullable(),
  wordCount: z.number().int().min(0).nullable(),
  crawlError: z.string().nullable(),
  fetchedAt: z.string().nullable(),
  source: CompetitorPageSourceSchema.optional(),
  sitemapBucket: CompetitorSitemapBucketSchema.nullable().optional(),
  lastmod: z.string().nullable().optional(),
  relevanceScore: z.number().min(0).max(100).nullable().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompetitorPageDto = z.infer<typeof CompetitorPageSchema>;

export const CompetitorSectionSchema = z.object({
  id: z.number().int().positive(),
  pageId: z.number().int().positive(),
  tag: CompetitorSectionTagSchema,
  text: z.string(),
  position: z.number().int().min(0),
  createdAt: z.string(),
});
export type CompetitorSectionDto = z.infer<typeof CompetitorSectionSchema>;

export const CompetitorInsightSchema = z.object({
  summary: z.string(),
  mandatoryTopics: z.array(z.string()),
  missingTopics: z.array(z.string()),
  weakPoints: z.array(z.string()),
  opportunities: z.array(z.string()),
  suggestedStructure: z.array(z.string()),
  priorities: z.array(
    z.object({
      topic: z.string(),
      priority: z.enum(["high", "medium", "low"]),
      reason: z.string(),
      evidenceUrls: z.array(z.string().url()),
    }),
  ),
  evidenceUrls: z.array(z.string().url()),
});
export type CompetitorInsight = z.infer<typeof CompetitorInsightSchema>;

export const CompetitorInsightDtoSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  ai: CompetitorInsightSchema,
  aiReason: z.string().nullable(),
  edited: CompetitorInsightSchema.nullable(),
  editedBy: z.string().nullable(),
  editedAt: z.string().nullable(),
  promptVersion: z.string(),
  model: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type CompetitorInsightDto = z.infer<typeof CompetitorInsightDtoSchema>;

export const SerpDiscoveryItemSchema = z.object({
  url: z.string().url(),
  normalizedUrl: z.string(),
  domain: z.string(),
  title: z.string(),
  snippet: z.string(),
  position: z.number().int().min(1),
});
export type SerpDiscoveryItem = z.infer<typeof SerpDiscoveryItemSchema>;

export const SerpDiscoverySchema = z.object({
  runId: z.number().int().positive(),
  query: z.string(),
  cached: z.boolean(),
  fetchedAt: z.string(),
  results: z.array(SerpDiscoveryItemSchema),
});
export type SerpDiscovery = z.infer<typeof SerpDiscoverySchema>;

export const CompetitorTopicSchema = z.object({
  topic: z.string(),
  normalizedTopic: z.string(),
  pageCount: z.number().int().min(1),
  sourceUrls: z.array(z.string().url()),
});
export type CompetitorTopic = z.infer<typeof CompetitorTopicSchema>;

export const CompanyCoverageSchema = z.object({
  topic: z.string(),
  covered: z.boolean(),
  status: CoverageStatusSchema.optional(),
  matchScore: z.number().int().min(0).max(100).optional(),
  matchedTitle: z.string().nullable().optional(),
  sourceUrls: z.array(z.string().url()),
});
export type CompanyCoverage = z.infer<typeof CompanyCoverageSchema>;

export const CompetitorComparisonSchema = z.object({
  runId: z.number().int().positive(),
  method: z.literal("rule-based"),
  topics: z.array(CompetitorTopicSchema),
  companyCoverageStatus: z.enum(["available", "unavailable"]),
  companyCoverage: z.array(CompanyCoverageSchema),
  contentGaps: z.array(
    z.object({
      topic: z.string(),
      sourceUrls: z.array(z.string().url()),
      reason: z.string(),
    }),
  ),
  noSeoMetricsClaimed: z.literal(true),
  computedAt: z.string(),
});
export type CompetitorComparison = z.infer<typeof CompetitorComparisonSchema>;

// ---------------------------------------------------------------------------
// Keyword discovery from competitors: page classification, sourced candidates,
// independent AI reviewers, consensus, user approval and the outline handoff.
// ---------------------------------------------------------------------------

const editableOf = <T extends z.ZodType>(value: T) =>
  z.object({
    ai: value,
    // Rows the AI has not reached yet are stored with aiReason null.
    aiReason: z.preprocess((v) => (v === null ? undefined : v), z.string().optional()),
    edited: value.nullable(),
    editedBy: z.string().nullable(),
    editedAt: z.string().nullable(),
  });

/** Type of one page (not of its domain). */
export const PageKindSchema = z.enum([
  "product",
  "category",
  "marketplace",
  "news_blog",
  "forum_ugc",
  "corporate_home",
  "irrelevant",
  "unknown",
]);
export type PageKind = z.infer<typeof PageKindSchema>;

export const PageClassificationMethodSchema = z.enum(["rule", "ai"]);

export const PageClassificationSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  pageId: z.number().int().positive(),
  kind: editableOf(PageKindSchema),
  intent: editableOf(IntentSchema.nullable()),
  confidence: z.number().min(0).max(1),
  method: PageClassificationMethodSchema,
  signals: z.array(z.string()),
  ambiguous: z.boolean(),
  updatedAt: z.string(),
});
export type PageClassificationDto = z.infer<typeof PageClassificationSchema>;

export const PageClassificationEditSchema = z
  .object({
    kind: PageKindSchema.optional(),
    intent: IntentSchema.nullable().optional(),
    reset: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) => v.reset === true || v.kind !== undefined || v.intent !== undefined,
    { message: "Cần ít nhất một thay đổi" },
  );
export type PageClassificationEdit = z.infer<
  typeof PageClassificationEditSchema
>;

export const CandidateSourceSchema = z.enum([
  "seed",
  "serp_title",
  "serp_snippet",
  "paa",
  "related",
  "page_title",
  "page_h1",
  "page_h2",
  "page_h3",
  "dataforseo",
  "manual",
]);
export type CandidateSource = z.infer<typeof CandidateSourceSchema>;

/** One traceable reason a candidate exists. `id` is what AI reviewers may cite. */
export const CandidateEvidenceSchema = z.object({
  id: z.string().min(1),
  source: CandidateSourceSchema,
  text: z.string(),
  url: z.string().url().nullable(),
  domain: z.string().nullable(),
  pageId: z.number().int().positive().nullable(),
  pageKind: PageKindSchema.nullable(),
  pageIntent: IntentSchema.nullable(),
  serpPosition: z.number().int().positive().nullable(),
});
export type CandidateEvidence = z.infer<typeof CandidateEvidenceSchema>;

/** Only numbers an API or user-supplied export returned; never estimated by AI. */
export const CandidateMetricSchema = z.object({
  name: z.enum(["search_volume", "rank_group", "rank_absolute"]),
  value: z.number().int().min(0),
  provider: z.enum(["dataforseo", "geekflare", "keywordtool", "manual"]),
  fetchedAt: z.string(),
  url: z.string().url().nullable(),
});
export type CandidateMetric = z.infer<typeof CandidateMetricSchema>;

export const ContentTypeSchema = z.enum([
  "blog",
  "product_page",
  "category_page",
  "none",
]);
export type ContentType = z.infer<typeof ContentTypeSchema>;

export const ReviewVerdictSchema = z.enum(["fit", "not_fit", "unsure"]);
export type ReviewVerdict = z.infer<typeof ReviewVerdictSchema>;

export const FitLevelSchema = z.enum(["high", "medium", "low", "none"]);
export type FitLevel = z.infer<typeof FitLevelSchema>;

export const RecommendationLabelSchema = z.enum([
  "nen_viet",
  "can_nhac",
  "loai",
]);
export type RecommendationLabel = z.infer<typeof RecommendationLabelSchema>;

export const ConsensusStateSchema = z.enum([
  "consensus",
  "majority",
  "disagreement",
  "single",
  "none",
]);
export type ConsensusState = z.infer<typeof ConsensusStateSchema>;

export const ConsensusSchema = z.object({
  state: ConsensusStateSchema,
  label: RecommendationLabelSchema.nullable(),
  needsReview: z.boolean(),
  score: z.number().int().min(0).max(100).nullable(),
  reviewersOk: z.number().int().min(0),
  reviewersTotal: z.number().int().min(0),
  votes: z.object({
    fit: z.number().int().min(0),
    not_fit: z.number().int().min(0),
    unsure: z.number().int().min(0),
  }),
  intent: IntentSchema.nullable(),
  contentType: ContentTypeSchema.nullable(),
  factors: z.object({
    productFit: z.number().min(0).max(1),
    businessFit: z.number().min(0).max(1),
    intentFit: z.number().min(0).max(1),
    evidence: z.number().min(0).max(1),
    agreement: z.number().min(0).max(1),
  }),
  explanation: z.array(z.string()),
  computedAt: z.string(),
});
export type Consensus = z.infer<typeof ConsensusSchema>;

export const CandidateDecisionSchema = z.enum([
  "pending",
  "approved",
  "rejected",
]);
export type CandidateDecision = z.infer<typeof CandidateDecisionSchema>;

export const CandidateReviewSchema = z.object({
  id: z.number().int().positive(),
  candidateId: z.number().int().positive(),
  roundId: z.number().int().positive(),
  provider: z.string(),
  model: z.string(),
  verdict: ReviewVerdictSchema,
  productFit: FitLevelSchema,
  businessFit: FitLevelSchema,
  intent: IntentSchema,
  contentType: ContentTypeSchema,
  reason: z.string(),
  evidenceIds: z.array(z.string()),
  createdAt: z.string(),
});
export type CandidateReviewDto = z.infer<typeof CandidateReviewSchema>;

export const KeywordCandidateSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  keyword: editableOf(z.string().min(1)),
  normalizedKey: z.string(),
  variants: z.array(z.string()),
  evidence: z.array(CandidateEvidenceSchema),
  metrics: z.array(CandidateMetricSchema),
  intentHint: IntentSchema.nullable(),
  intent: editableOf(IntentSchema.nullable()),
  contentType: editableOf(ContentTypeSchema.nullable()),
  decision: editableOf(CandidateDecisionSchema),
  consensus: ConsensusSchema.nullable(),
  hupunaCoverage: HupunaCoverageSchema.nullable().optional(),
  reviews: z.array(CandidateReviewSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type KeywordCandidateDto = z.infer<typeof KeywordCandidateSchema>;

export const CandidateListQuerySchema = z.object({
  decision: CandidateDecisionSchema.optional(),
  label: z.enum(["nen_viet", "can_nhac", "loai", "unreviewed"]).optional(),
  needsReview: z.enum(["true", "false"]).optional(),
  domain: z.string().trim().max(255).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export type CandidateListQuery = z.infer<typeof CandidateListQuerySchema>;

export const CandidateListSchema = z.object({
  items: z.array(KeywordCandidateSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});
export type CandidateList = z.infer<typeof CandidateListSchema>;

export const CandidateEditSchema = z
  .object({
    keyword: z.string().trim().min(1).max(200).optional(),
    intent: IntentSchema.nullable().optional(),
    contentType: ContentTypeSchema.nullable().optional(),
    decision: CandidateDecisionSchema.optional(),
    reset: z.boolean().optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.reset === true ||
      v.keyword !== undefined ||
      v.intent !== undefined ||
      v.contentType !== undefined ||
      v.decision !== undefined,
    { message: "Cần ít nhất một thay đổi" },
  );
export type CandidateEdit = z.infer<typeof CandidateEditSchema>;

export const CandidateBulkDecisionSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(200),
    decision: CandidateDecisionSchema,
  })
  .strict();
export type CandidateBulkDecision = z.infer<typeof CandidateBulkDecisionSchema>;

export const AddManualCandidatesSchema = z
  .object({
    keywords: z
      .array(
        z.object({
          keyword: z.string().trim().min(1).max(200),
          volume: z.number().int().min(0).nullable().optional(),
        }),
      )
      .min(1)
      .max(100),
    sourceNote: z.string().trim().max(120).optional(),
  })
  .strict();
export type AddManualCandidates = z.infer<typeof AddManualCandidatesSchema>;

export const AddManualCandidatesResultSchema = z.object({
  added: z.number().int().min(0),
  merged: z.number().int().min(0),
  skipped: z.number().int().min(0),
});
export type AddManualCandidatesResult = z.infer<
  typeof AddManualCandidatesResultSchema
>;

export const ReviewRoundStatusSchema = z.enum([
  "queued",
  "running",
  "done",
  "partial",
  "failed",
]);
export type ReviewRoundStatus = z.infer<typeof ReviewRoundStatusSchema>;

export const ReviewCallSchema = z.object({
  id: z.number().int().positive(),
  roundId: z.number().int().positive(),
  provider: z.string(),
  model: z.string(),
  batch: z.number().int().min(0),
  status: z.enum(["ok", "failed", "invalid"]),
  validItems: z.number().int().min(0),
  invalidItems: z.number().int().min(0),
  error: z.string().nullable(),
  promptVersion: z.string(),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
});
export type ReviewCallDto = z.infer<typeof ReviewCallSchema>;

export const ReviewRoundSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  status: ReviewRoundStatusSchema,
  providers: z.array(z.object({ name: z.string(), model: z.string() })),
  candidateCount: z.number().int().min(0),
  plannedCalls: z.number().int().min(0),
  error: z.string().nullable(),
  startedBy: z.string(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  calls: z.array(ReviewCallSchema),
});
export type ReviewRoundDto = z.infer<typeof ReviewRoundSchema>;

export const ReviewEstimateSchema = z.object({
  providers: z.array(z.object({ name: z.string(), model: z.string() })),
  missingProviders: z.array(z.string()),
  candidateCount: z.number().int().min(0),
  batches: z.number().int().min(0),
  plannedCalls: z.number().int().min(0),
  independent: z.boolean(),
  warning: z.string(),
});
export type ReviewEstimate = z.infer<typeof ReviewEstimateSchema>;

export const StartReviewSchema = z
  .object({ confirmCost: z.literal(true) })
  .strict();

export const ReviewStartedSchema = z.object({
  jobId: z.string(),
  round: ReviewRoundSchema,
});

export const CompetitorWorkspaceSchema = z.object({
  run: CompetitorRunSchema,
  domains: z.array(CompetitorDomainSchema).optional(),
  serpResults: z.array(SerpDiscoveryItemSchema),
  domainKeywords: z.array(CompetitorDomainKeywordSchema),
  pages: z.array(CompetitorPageSchema),
  sections: z.array(CompetitorSectionSchema),
  classifications: z.array(PageClassificationSchema),
  latestRound: ReviewRoundSchema.nullable(),
  referenceOutline: z.lazy(() => ReferenceOutlineDtoSchema).nullable(),
  semanticKeywords: z
    .lazy(() => SemanticKeywordPackSchema)
    .nullable()
    .optional(),
  candidateStats: z.object({
    total: z.number().int().min(0),
    approved: z.number().int().min(0),
    rejected: z.number().int().min(0),
    needsReview: z.number().int().min(0),
    unreviewed: z.number().int().min(0),
  }),
});
export type CompetitorWorkspace = z.infer<typeof CompetitorWorkspaceSchema>;

/** What a future outline step receives: only keywords a person approved. */
export const ApprovedKeywordHandoffSchema = z.object({
  runId: z.number().int().positive(),
  seedKeyword: z.string(),
  researchMode: CompetitorResearchModeSchema,
  generatedAt: z.string(),
  keywords: z.array(
    z.object({
      candidateId: z.number().int().positive(),
      keyword: z.string(),
      normalizedKey: z.string(),
      intent: IntentSchema.nullable(),
      contentType: ContentTypeSchema.nullable(),
      label: RecommendationLabelSchema.nullable(),
      score: z.number().int().min(0).max(100).nullable(),
      consensusState: ConsensusStateSchema,
      approvedBy: z.string(),
      approvedAt: z.string(),
      evidence: z.array(CandidateEvidenceSchema),
      metrics: z.array(CandidateMetricSchema),
    }),
  ),
});
export type ApprovedKeywordHandoff = z.infer<
  typeof ApprovedKeywordHandoffSchema
>;

export const ReferenceOutlineGroupSchema = z.enum([
  "mandatory",
  "opportunity",
  "faq",
]);
export type ReferenceOutlineGroup = z.infer<typeof ReferenceOutlineGroupSchema>;

export const ReferenceOutlineSectionSchema = z.object({
  id: z.string().min(1),
  tag: z.enum(["h2", "h3"]),
  heading: z.string().min(1),
  group: ReferenceOutlineGroupSchema,
  reason: z.string().min(1),
  candidateIds: z.array(z.number().int().positive()),
  evidenceUrls: z.array(z.string().url()),
});
export type ReferenceOutlineSection = z.infer<
  typeof ReferenceOutlineSectionSchema
>;

export const ReferenceOutlineOptionSchema = z.object({
  id: z.string().min(1),
  contentType: z.enum(["blog", "product_page", "category_page"]),
  angle: z.string().min(1),
  targetAudience: z.string().min(1),
  summary: z.string().min(1),
  titleOptions: z.array(z.string().min(1)).min(1).max(5),
  metaDescription: z.string().min(1).optional(),
  slug: z.string().min(1).optional(),
  suggestedH1: z.string().min(1),
  sections: z.array(ReferenceOutlineSectionSchema),
});
export type ReferenceOutlineOption = z.infer<
  typeof ReferenceOutlineOptionSchema
>;

export const ReferenceOutlineRuleReportSchema = z.object({
  passed: z.boolean(),
  rounds: z.number().int().min(0),
  ruleSetVersion: z.string(),
  findings: z.array(
    z.object({
      ruleId: z.string(),
      level: z.enum(["H", "B", "W"]),
      quote: z.string().optional(),
      message: z.string(),
    }),
  ),
});
export type ReferenceOutlineRuleReport = z.infer<
  typeof ReferenceOutlineRuleReportSchema
>;

export const ReferenceOutlinePayloadSchema = z.object({
  recommendedContentType: z.enum(["blog", "product_page", "category_page"]),
  summary: z.string().min(1),
  suggestedH1: z.string().min(1),
  sections: z.array(ReferenceOutlineSectionSchema),
  options: z.array(ReferenceOutlineOptionSchema).optional(),
  ruleReport: ReferenceOutlineRuleReportSchema.optional(),
});
export type ReferenceOutlinePayload = z.infer<
  typeof ReferenceOutlinePayloadSchema
>;

export const ReferenceOutlineDtoSchema = z.object({
  id: z.number().int().positive(),
  runId: z.number().int().positive(),
  roundId: z.number().int().positive().nullable(),
  outline: ReferenceOutlinePayloadSchema,
  model: z.string(),
  promptVersion: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ReferenceOutlineDto = z.infer<typeof ReferenceOutlineDtoSchema>;

export const UpdateReferenceOutlineOptionSchema = z.object({
  optionId: z.string().min(1),
  titleOptions: z.array(z.string().trim().min(1)).min(1).max(5).optional(),
  metaDescription: z.string().trim().min(1).optional(),
  slug: z.string().trim().min(1).optional(),
  suggestedH1: z.string().trim().min(1).optional(),
  summary: z.string().trim().min(1).optional(),
  sections: z.array(ReferenceOutlineSectionSchema).optional(),
});
export type UpdateReferenceOutlineOption = z.infer<
  typeof UpdateReferenceOutlineOptionSchema
>;

export const AiEditReferenceOutlineTargetSchema = z.enum([
  "seo_meta",
  "h1",
  "section",
]);
export type AiEditReferenceOutlineTarget = z.infer<
  typeof AiEditReferenceOutlineTargetSchema
>;

export const AiEditReferenceOutlineSchema = z.object({
  optionId: z.string().min(1),
  target: AiEditReferenceOutlineTargetSchema,
  sectionId: z.string().min(1).optional(),
  instruction: z
    .string()
    .trim()
    .min(3, "Nhập yêu cầu chỉnh sửa tối thiểu 3 ký tự")
    .max(500),
});
export type AiEditReferenceOutline = z.infer<
  typeof AiEditReferenceOutlineSchema
>;

export const AiEditReferenceOutlineResultSchema = z.object({
  optionId: z.string().min(1),
  target: AiEditReferenceOutlineTargetSchema,
  sectionId: z.string().nullable(),
  proposedOption: ReferenceOutlineOptionSchema,
  ruleReport: ReferenceOutlineRuleReportSchema,
  note: z.string(),
});
export type AiEditReferenceOutlineResult = z.infer<
  typeof AiEditReferenceOutlineResultSchema
>;

export const SemanticKeywordKindSchema = z.enum(["lsi", "semantic"]);
export type SemanticKeywordKind = z.infer<typeof SemanticKeywordKindSchema>;

export const SemanticKeywordCategorySchema = z.enum([
  "spec_material",
  "application",
  "benefit_feature",
  "synonym_context",
]);
export type SemanticKeywordCategory = z.infer<
  typeof SemanticKeywordCategorySchema
>;

export const SemanticKeywordItemSchema = z.object({
  id: z.string().min(1),
  term: z.string().trim().min(1).max(120),
  normalizedKey: z.string().min(1),
  kind: SemanticKeywordKindSchema,
  category: SemanticKeywordCategorySchema,
  pageCount: z.number().int().min(0),
  totalPages: z.number().int().min(0),
  selected: z.boolean(),
  source: z.enum(["rule", "ai", "manual"]),
  reason: z.string().nullable().optional(),
  sampleUrls: z.array(z.string()).default([]),
});
export type SemanticKeywordItem = z.infer<typeof SemanticKeywordItemSchema>;

export const SemanticKeywordPackSchema = z.object({
  runId: z.number().int().positive(),
  items: z.array(SemanticKeywordItemSchema),
  model: z.string().nullable(),
  updatedAt: z.string(),
});
export type SemanticKeywordPack = z.infer<typeof SemanticKeywordPackSchema>;

export const UpdateSemanticKeywordsSchema = z.object({
  selectedIds: z.array(z.string().min(1)).optional(),
  addManual: z
    .array(
      z.object({
        term: z.string().trim().min(1).max(120),
        kind: SemanticKeywordKindSchema.default("semantic"),
        category: SemanticKeywordCategorySchema.default("synonym_context"),
      }),
    )
    .max(50)
    .optional(),
  removeIds: z.array(z.string().min(1)).optional(),
});
export type UpdateSemanticKeywords = z.infer<
  typeof UpdateSemanticKeywordsSchema
>;

/** Nhận diện nhanh từ khóa đuôi dài (Long-tail): từ 4 từ trở lên (tránh từ khóa gốc ngắn). */
export function isLongTailKeyword(keyword: string): boolean {
  const words = keyword.trim().split(/\s+/).filter(Boolean);
  return words.length >= 4;
}

/** What kind of page a reading source is; only guides, standards and news may be cited under an article. */
export const ReadingPageKindSchema = z.enum([
  "guide",
  "standard",
  "news",
  "shop",
  "other",
]);
export type ReadingPageKind = z.infer<typeof ReadingPageKindSchema>;

/** One page read in full for the keyword. `facts` keeps only quotes that code found in the page. */
export const ReadingSourceSchema = z.object({
  url: z.string(),
  domain: z.string(),
  title: z.string().nullable(),
  origin: z.enum(["vn", "foreign"]),
  /** The search that led to the page. */
  query: z.string(),
  position: z.number().int().nullable(),
  wordCount: z.number().int().nullable(),
  /** The day the page says it was written or last changed, as YYYY-MM-DD. */
  publishedAt: z.string().nullable().optional(),
  read: z.boolean(),
  error: z.string().nullable(),
  kind: ReadingPageKindSchema.nullable(),
  authoritative: z.boolean(),
  points: z.array(z.string()),
  facts: z.array(z.object({ text: z.string(), quote: z.string() })),
  questions: z.array(z.string()),
  missing: z.string().nullable(),
});
export type ReadingSource = z.infer<typeof ReadingSourceSchema>;

export const ReadingTopicSchema = z.object({
  topic: z.string(),
  detail: z.string(),
  sourceUrls: z.array(z.string()),
});
export type ReadingTopic = z.infer<typeof ReadingTopicSchema>;

export const ReadingSynthesisSchema = z.object({
  searchNeed: z.string(),
  /** Points the top pages share: an article without them is incomplete. */
  mustHave: z.array(ReadingTopicSchema),
  /** Points few or no Vietnamese pages cover. */
  opportunities: z.array(ReadingTopicSchema),
  /** Changes, rules and findings from foreign or official pages that Vietnamese pages do not tell yet. Missing in readings from before 2026-12-26. */
  updates: z.array(ReadingTopicSchema).optional(),
  questions: z.array(z.string()),
  terms: z.array(z.string()),
  /** What the reader should decide or do after the article. */
  conclusion: z.array(z.string()),
});
export type ReadingSynthesis = z.infer<typeof ReadingSynthesisSchema>;

/** The full reading of the pages that rank for the keyword, Vietnamese and foreign. */
export const CompetitorReadingSchema = z.object({
  runId: z.number().int().positive(),
  keyword: z.string(),
  relatedKeywords: z.array(z.string()),
  foreignQueries: z.array(z.string()),
  /** Few Vietnamese pages cover the keyword, so foreign pages lead. */
  thinVietnamese: z.boolean(),
  sources: z.array(ReadingSourceSchema),
  synthesis: ReadingSynthesisSchema.nullable(),
  updatedAt: z.string(),
});
export type CompetitorReading = z.infer<typeof CompetitorReadingSchema>;

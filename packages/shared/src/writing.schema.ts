// Article writing (stage C): the contract between the web and the Python writer.
import { z } from "zod";
import { IntentSchema } from "./handoff.schema";
import {
  ArticleDraftSchema,
  DraftLinkSchema,
  IntentLayoutSchema,
  IntentListSchema,
  OutlineBriefSchema,
  OutlineSchema,
  PlannedLinkTargetSchema,
  FindingTargetSchema,
  RuleReportSchema,
} from "./rules.schema";

export const PageTypeSchema = z.enum(["blog", "product", "rewrite"]);
export const SourceSnapshotSchema = z.object({
  title: z.string(), metaDescription: z.string(), slug: z.string(), wordCount: z.number().int().nonnegative(),
  headings: z.array(z.object({ level: z.union([z.literal(2), z.literal(3)]), text: z.string() })), fetchedAt: z.string(),
});
export type SourceSnapshot = z.infer<typeof SourceSnapshotSchema>;
export const RewritePreviewSchema = SourceSnapshotSchema.extend({ suggestedKeyword: z.string() });
export type RewritePreview = z.infer<typeof RewritePreviewSchema>;
export const ArticleStatusSchema = z.enum(["new", "outline_review", "writing", "draft", "approved"]);
export type ArticleStatus = z.infer<typeof ArticleStatusSchema>;

/** Tone and outline shape chosen for one article. */
export const WritingStyleSchema = z.object({
  tone: z.enum(["tu_van", "chuyen_gia", "than_thien", "thuyet_phuc"]).default("tu_van"),
  toneNote: z.string().max(300).default(""),
  h2Count: z.number().int().min(1).max(8).nullable().default(null),
  allowH3: z.boolean().default(true),
  targetWords: z.number().int().min(500).max(4000).default(1200),
  /** An id from ARTICLE_FRAMES or of a frame someone added; "auto" lets the keyword decide. */
  frame: z.string().regex(/^[a-z0-9_-]{1,80}$/).default("auto"),
  /** Off: the outline plans no links. Asking the AI for links in one section still works. */
  addLinks: z.boolean().default(true),
});
export type WritingStyle = z.infer<typeof WritingStyleSchema>;

export const ArticleCreateSchema = z.object({
  ideaLinkUrls: z.array(z.string().url()).max(7).optional(),
  focusKeyword: z.string().trim().min(1),
  secondaryKeywords: z.array(z.string()).max(30).default([]),
  questions: z.array(z.string()).max(10).default([]),
  groupId: z.number().int(),
  intent: IntentSchema.default("commercial"),
  /** Absent means just `intent`; when given, `intent` is its first element. */
  intents: IntentListSchema.optional(),
  /** Ignored when there is a single intent. */
  intentLayout: IntentLayoutSchema.default("blocks"),
  pageType: PageTypeSchema.default("blog"),
  sourceUrl: z.string().nullable().optional(),
  researchMode: z.boolean().default(false),
  notes: z.string().default(""),
  /** "Thông tin của Hupuna cho bài này": the only source for level-3 facts. */
  facts: z.string().max(2000).default(""),
  /** The competitor analysis run this article is based on. */
  competitorRunId: z.number().int().nullable().default(null),
  style: WritingStyleSchema.prefault({}),
}).superRefine((value, ctx) => {
  if (value.pageType === "rewrite") {
    if (!value.sourceUrl) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sourceUrl"], message: "Bài viết lại cần link bài cũ" });
    else if (!/^https?:\/\//i.test(value.sourceUrl)) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sourceUrl"], message: "Link phải bắt đầu bằng http:// hoặc https://" });
  }
});
export type ArticleCreate = z.infer<typeof ArticleCreateSchema>;

/** The answer of POST /writing/articles/series: one article per angle, already being written. */
export const ArticleSeriesResultSchema = z.object({
  articles: z.array(z.object({ id: z.number().int(), angle: z.string() })),
});
export const ArticleManyResultSchema = z.object({
  articles: z.array(z.object({ id: z.number().int(), keyword: z.string() })),
});
export type ArticleManyResult = z.infer<typeof ArticleManyResultSchema>;
export type ArticleSeriesResult = z.infer<typeof ArticleSeriesResultSchema>;
export const ArticleTypeBodySchema = z.object({ pageType: PageTypeSchema, researchMode: z.boolean(), sourceUrl: z.string().nullable().optional() }).superRefine((v, ctx) => {
  if (v.pageType === "rewrite" && (!v.sourceUrl || !/^https?:\/\//i.test(v.sourceUrl))) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["sourceUrl"], message: "Bài viết lại cần link hợp lệ" });
});

/** The body of PUT /writing/articles/{id}/facts. */
export const ArticleFactsSchema = z.object({
  facts: z.string().max(2000),
  competitorRunId: z.number().int().nullable().default(null),
});
export type ArticleFacts = z.infer<typeof ArticleFactsSchema>;

/** The body of PUT /writing/articles/{id}/keyword: the main keyword, also replaced in the outline, the text and the image alts. */
export const ArticleKeywordSchema = z.object({ focusKeyword: z.string().trim().min(1).max(500) });

/** The body of PUT /writing/articles/{id}/products: null = the tool chooses, a list = exactly these. */
export const ArticleProductsSchema = z.object({
  productIds: z
    .array(z.number().int().positive())
    .max(20)
    .nullable()
    .refine((ids) => ids === null || new Set(ids).size === ids.length, "Sản phẩm bị chọn trùng"),
});
export type ArticleProducts = z.infer<typeof ArticleProductsSchema>;

/** GET /writing/articles/{id}/products: what the writer will give the AI for this article right now. */
export const ArticleProductListSchema = z.object({
  auto: z.boolean(),
  /** The saved choice as stored, including ids no longer in the catalog; null while the tool chooses. */
  storedIds: z.array(z.number().int()).nullable().default(null),
  items: z.array(z.object({
    id: z.number().int(),
    name: z.string(),
    price: z.string().nullable().default(null),
    syncedAt: z.string().nullable().default(null),
  })),
});
export type ArticleProductList = z.infer<typeof ArticleProductListSchema>;

export const EvidenceRecordSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["web", "catalog", "company", "rewrite", "competitor"]),
  title: z.string(),
  url: z.string().url().nullable(),
  excerpt: z.string().min(1),
  capturedAt: z.string(),
  sourceVersion: z.string().regex(/^[a-f0-9]{64}$/),
});
export type EvidenceRecord = z.infer<typeof EvidenceRecordSchema>;

export const TopicSnapshotTargetSchema = PlannedLinkTargetSchema;

export const TopicSnapshotSectionSchema = z.object({
  sectionId: z.string().min(1),
  heading: z.string().min(1),
  level: z.union([z.literal(2), z.literal(3)]),
  angle: z.string(),
  mustCover: z.array(z.string()),
  evidenceIds: z.array(z.string()),
  targets: z.array(TopicSnapshotTargetSchema),
  targetWords: z.number().int().positive(),
});

/** Shared input frozen once for every voice writing this topic. */
export const TopicSnapshotSchema = z.object({
  snapshotId: z.string().regex(/^snap_[a-f0-9]{32}$/),
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  outlineVersionId: z.number().int().nullable(),
  focusKeyword: z.string().min(1),
  secondaryKeywords: z.array(z.string()),
  questions: z.array(z.string()),
  intent: IntentSchema,
  intents: IntentListSchema,
  intentLayout: IntentLayoutSchema,
  pageType: PageTypeSchema,
  reader: z.string(),
  articleGoal: z.string(),
  decision: z.string(),
  titles: z.tuple([z.string(), z.string(), z.string()]),
  chosenTitle: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  title: z.string().min(1),
  h1: z.string().min(1),
  metaDescription: z.string(),
  slug: z.string(),
  faq: z.array(z.string()),
  conclusion: z.string(),
  limits: z.object({ targetWords: z.number().int().positive() }),
  sourceUrl: z.string().url().nullable(),
  sourceSnapshot: SourceSnapshotSchema.nullable(),
  outline: OutlineSchema,
  brief: OutlineBriefSchema,
  sections: z.array(TopicSnapshotSectionSchema).min(1),
  evidence: z.array(EvidenceRecordSchema),
});
export type TopicSnapshot = z.infer<typeof TopicSnapshotSchema>;

const AutoFixedSchema = z.object({ count: z.number().int().nonnegative(), ruleIds: z.array(z.string()) });

export const OutlineDocSchema = z.object({
  autoFixed: AutoFixedSchema.nullish(),
  evidence: z.array(EvidenceRecordSchema).optional(),
  outline: OutlineSchema,
  chosenTitle: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  brief: OutlineBriefSchema,
  snapshot: TopicSnapshotSchema.optional(),
});
export type OutlineDoc = z.infer<typeof OutlineDocSchema>;

export const FaqItemSchema = z.object({ question: z.string(), answer: z.string() });
export type FaqItem = z.infer<typeof FaqItemSchema>;

export const DraftDocSchema = z.object({
  autoFixed: AutoFixedSchema.nullish(),
  draft: ArticleDraftSchema,
  faq: z.array(FaqItemSchema),
  generationMode: z.literal("mock").optional(),
  /** parts that did not finish: section index, -1 is the intro */
  incomplete: z.array(z.number().int()),
  /** Links picked for the article, kept beside the text and joined into the HTML only on export. */
  links: z.array(DraftLinkSchema).default([]),
  /** Suggestions made right after writing; usable only while `versionId` is the current draft version. */
  linkSuggestions: z.lazy(() => LinkSuggestionsSchema.extend({ versionId: z.number().int().positive() })).optional(),
});
export type DraftDoc = z.infer<typeof DraftDocSchema>;

export const LinkSuggestionSchema = z.object({
  sectionIndex: z.number().int().min(-1),
  sectionId: z.string().min(1).optional(),
  targetId: z.string().min(1),
  anchor: z.string(),
  quote: z.string().min(1),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  versionId: z.number().int().positive(),
  url: z.string(),
  title: z.string(),
  kind: z.enum(["internal", "external"]),
  reason: z.string(),
}).refine((suggestion) => suggestion.end > suggestion.start, {
  message: "Vị trí anchor không hợp lệ",
  path: ["end"],
});
export type LinkSuggestion = z.infer<typeof LinkSuggestionSchema>;
export const LinkSuggestionsSchema = z.object({ suggestions: z.array(LinkSuggestionSchema), note: z.string() });

export const SkipSchema = z.object({
  ruleId: z.string(),
  quote: z.string().nullable(),
  target: FindingTargetSchema.optional(),
  /** Version that first carried this skip; absent on legacy records. */
  draftVersionId: z.number().int().optional(),
  reason: z.string().min(5),
});
export type Skip = z.infer<typeof SkipSchema>;
export const SkipRequestSchema = SkipSchema.omit({ draftVersionId: true }).extend({
  /** Required for target-aware requests; optional for legacy clients. */
  expectedVersionId: z.number().int().optional(),
});
export type SkipRequest = z.infer<typeof SkipRequestSchema>;

/** Where an openly licensed picture comes from; shown under it wherever the article goes. */
export const ImageCreditSchema = z.object({
  id: z.string(),
  title: z.string(),
  creator: z.string(),
  license: z.string(),
  licenseUrl: z.string(),
  sourceUrl: z.string(),
});
export type ImageCredit = z.infer<typeof ImageCreditSchema>;
/** A picture this place had before; the person can go back to it. */
export const ImageVersionSchema = z.object({
  generatedImageId: z.string(),
  generatedModel: z.string().optional(),
  referenceUrl: z.string().optional(),
  publishedUrl: z.string().optional(),
  publishedWidth: z.number().int().optional(),
  publishedHeight: z.number().int().optional(),
  credit: ImageCreditSchema.optional(),
  change: z.string().optional(),
});
export const ImageIdeaSchema = z.object({
  shot: z.string(),
  alt: z.string(),
  caption: z.string().optional(),
  filename: z.string().optional(),
  sectionIndex: z.number().int().optional(),
  placement: z.enum(["top", "bottom"]).optional(),
  generatedImageId: z.string().optional(),
  generatedModel: z.string().optional(),
  referenceUrl: z.string().optional(),
  publishedUrl: z.string().optional(),
  /** Pixels of the file at `publishedUrl`, so a page keeps the place free while it loads. */
  publishedWidth: z.number().int().optional(),
  publishedHeight: z.number().int().optional(),
  credit: ImageCreditSchema.optional(),
  /** Made by AI and not yet accepted by a person: left out of the article until then. */
  pending: z.boolean().optional(),
  /** What the person asked to change to get this picture. */
  change: z.string().optional(),
  /** Newest first. */
  versions: z.array(ImageVersionSchema).optional(),
  selected: z.boolean().optional(),
});

/** A picture the company website lists itself. */
export const SiteImageSchema = z.object({
  url: z.string(),
  previewUrl: z.string(),
  name: z.string(),
  alt: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  product: z.string().nullable(),
  pageUrl: z.string().nullable(),
});
export type SiteImage = z.infer<typeof SiteImageSchema>;
/** One part of the website's picture list, as read by the person's browser. */
export const SaveSiteImagesSchema = z.object({
  startedAt: z.iso.datetime(),
  last: z.boolean(),
  images: z.array(z.object({ url: z.string().max(500), label: z.string().trim().min(1).max(300) })).max(1_000),
});
export type SaveSiteImages = z.infer<typeof SaveSiteImagesSchema>;
export const SiteImageStatusSchema = z.object({
  siteUrl: z.string(),
  count: z.number(),
  syncedAt: z.string().nullable(),
});
export type SiteImageStatus = z.infer<typeof SiteImageStatusSchema>;
/** A picture from a library whose licence allows use by a shop. `id` is "library:number". */
export const FreeImageSchema = z.object({
  id: z.string(),
  source: z.string(),
  title: z.string(),
  creator: z.string(),
  license: z.string(),
  sourceUrl: z.string(),
  previewUrl: z.string(),
  width: z.number().nullable(),
  height: z.number().nullable(),
  tags: z.array(z.string()),
});
export type FreeImage = z.infer<typeof FreeImageSchema>;
export const ImageSourceProblemSchema = z.object({ source: z.string(), reason: z.string() });
export type ImageSourceProblem = z.infer<typeof ImageSourceProblemSchema>;
/** One picture proposed for a place in the article: from the website (`url`) or a library (`freeImageId`). */
export const ImageCandidateSchema = z.object({
  url: z.string().nullable(),
  freeImageId: z.string().nullable(),
  previewUrl: z.string(),
  title: z.string(),
  source: z.string(),
  creator: z.string(),
  license: z.string(),
  sourceUrl: z.string().nullable(),
});
export type ImageCandidate = z.infer<typeof ImageCandidateSchema>;
/** A picture anywhere on the web. Its rights are unknown: only to look at. */
export const WebImageSchema = z.object({
  url: z.string(),
  previewUrl: z.string(),
  title: z.string(),
  domain: z.string(),
  pageUrl: z.string(),
});
export type WebImage = z.infer<typeof WebImageSchema>;
export const FoundImagesSchema = z.object({
  slots: z.array(z.object({ index: z.number(), shot: z.string(), candidates: z.array(ImageCandidateSchema), references: z.array(WebImageSchema).default([]) })),
  unavailable: z.array(ImageSourceProblemSchema),
});
export type FoundImages = z.infer<typeof FoundImagesSchema>;
export const SimilarTitleSchema = z.object({ title: z.string(), url: z.string() });

export const ArticleSummarySchema = z.object({
  id: z.number(),
  pageType: PageTypeSchema.nullish(),
  focusKeyword: z.string(),
  status: ArticleStatusSchema,
  title: z.string().nullable(),
  updatedAt: z.string(),
  /** Parts of the draft nobody has written yet. */
  missingParts: z.number().int().nonnegative().default(0),
  /** Why the last AI job stopped. */
  runError: z.string().nullish(),
});
export type ArticleSummary = z.infer<typeof ArticleSummarySchema>;

export const VersionSummarySchema = z.object({
  id: z.number(),
  kind: z.enum(["outline", "draft"]),
  author: z.enum(["ai", "user"]),
  note: z.string(),
  createdBy: z.string(),
  createdAt: z.string(),
});
export type VersionSummary = z.infer<typeof VersionSummarySchema>;

const ArticleDetailObject = z.object({
  id: z.number(),
  /** Why the last AI job stopped; absent once a job ends well. */
  runError: z.string().nullish(),
  focusKeyword: z.string(),
  secondaryKeywords: z.array(z.string()),
  questions: z.array(z.string()),
  groupId: z.number(),
  intent: IntentSchema,
  /** Main intent first. Detail from before several intents has none: it is `[intent]`. */
  intents: IntentListSchema.optional(),
  intentLayout: IntentLayoutSchema.default("blocks"),
  pageType: PageTypeSchema,
  sourceUrl: z.string().nullable(),
  source: SourceSnapshotSchema.nullable(),
  researchMode: z.boolean(),
  research: z.object({
    summary: z.string(),
    facts: z.array(z.object({ text: z.string(), sourceUrl: z.string().url(), evidenceId: z.string().nullish() })),
    evidence: z.array(EvidenceRecordSchema).optional(),
    sources: z.array(z.object({ title: z.string(), url: z.string().url() })),
    searchedAt: z.string(),
  }).nullable().optional(),
  notes: z.string(),
  facts: z.string().max(2000),
  competitorRunId: z.number().int().nullable(),
  /** null = the tool picks the site products; a list = the user's own choice. */
  productIds: z.array(z.number().int()).nullable().default(null),
  style: WritingStyleSchema,
  status: ArticleStatusSchema,
  outline: OutlineDocSchema.nullable(),
  outlineReport: RuleReportSchema.nullable(),
  outlineVersionId: z.number().nullable(),
  draft: DraftDocSchema.nullable(),
  draftReport: RuleReportSchema.nullable(),
  draftVersionId: z.number().nullable(),
  approvedVersionId: z.number().nullable(),
  skips: z.array(SkipSchema),
  images: z.array(ImageIdeaSchema),
  similarTitles: z.array(SimilarTitleSchema),
});
export const ArticleDetailSchema = ArticleDetailObject.transform((detail) => ({
  ...detail,
  intents: detail.intents ?? [detail.intent],
}));
export type ArticleDetail = z.infer<typeof ArticleDetailSchema>;

export const OutlineAiEditSchema = z.object({
  instruction: z.string().trim().min(1).max(1000),
  sectionIndex: z.number().int().nullable(),
});
export type OutlineAiEdit = z.infer<typeof OutlineAiEditSchema>;

/** Replacements for the title, the meta description or the sapo; the user picks one. */
export const IdeasSchema = z.object({
  options: z.array(z.object({ text: z.string(), claims: z.array(z.object({ sentence: z.string(), sourceId: z.string() })) })),
});
export type IdeaOption = z.infer<typeof IdeasSchema>["options"][number];
export type IdeaField = "title" | "meta" | "sapo";

/** The facts an article may cite. */
export const ArticleSourceSchema = z.object({ id: z.string(), text: z.string() });
export type ArticleSource = z.infer<typeof ArticleSourceSchema>;

export const VersionContentSchema = z.object({
  id: z.number(),
  kind: z.enum(["outline", "draft"]),
  note: z.string(),
  content: z.union([DraftDocSchema, OutlineDocSchema]),
});

/** A catalog product as far as the source picker needs it. */
export const ProductNameSchema = z.object({ id: z.number(), name: z.string() });

/** UTF-16 offsets and SHA-256 of the full saved section as UTF-8 with LF line endings. */
export const DraftEditRangeSchema = z.object({
  versionId: z.number().int().positive(),
  start: z.number().int().nonnegative(),
  end: z.number().int().positive(),
  textHash: z.string().length(64).regex(/^[0-9a-f]+$/i),
}).refine(({ start, end }) => end > start, { message: "Vùng chọn phải có nội dung", path: ["end"] });

export const DraftAiEditSchema = z
  .object({
    sectionIndex: z.number().int().min(-1),
    selection: z.string().min(1).nullable(),
    placeholder: z.string().min(1).optional(),
    range: DraftEditRangeSchema.optional(),
    action: z.enum(["shorter", "longer", "simpler", "natural", "custom", "fill"]),
    instruction: z.string().nullable(),
  })
  .refine((e) => !e.range || e.selection !== null, { message: "Thiếu đoạn được chọn", path: ["selection"] })
  .refine((e) => !["custom", "fill"].includes(e.action) || !!e.instruction?.trim(), { message: "Nhập yêu cầu cho AI", path: ["instruction"] })
  .refine((e) => e.action !== "fill" || (e.selection !== null && (e.instruction?.length ?? 0) <= 500), { message: "Chọn câu cần điền và nhập tối đa 500 ký tự" })
  .refine((e) => !e.placeholder || (e.action === "fill" && !!e.selection?.includes(e.placeholder)), { message: "Chỗ trống phải nằm trong câu được chọn" });
export type DraftAiEdit = z.infer<typeof DraftAiEditSchema>;

/** One whole-article review edit proposed by the model. */
export const ReviewEditSchema = z.object({
  sectionIndex: z.number().int(),
  quote: z.string(),
  replacement: z.string(),
  reason: z.string(),
  kind: z.enum(["lap_y", "lac_de", "dai_dong", "mau_thuan", "loi_chan", "thieu_y", "giong_van"]),
});
export type ReviewEdit = z.infer<typeof ReviewEditSchema>;

/** The answer of POST writing/articles/{id}/draft/review. */
export const ReviewEditsSchema = z.object({ edits: z.array(ReviewEditSchema).max(12) });
export type ReviewEdits = z.infer<typeof ReviewEditsSchema>;

export const ExportPackageSchema = z.object({
  title: z.string(),
  /** On-page article H1 heading (separate from SEO title; falls back to `title` when omitted/empty). */
  h1: z.string().optional(),
  meta: z.string(),
  slug: z.string(),
  focusKeyword: z.string(),
  secondaryKeywords: z.array(z.string()),
  html: z.string(),
  faq: z.array(FaqItemSchema),
  faqHtml: z.string(),
  /** FAQPage JSON-LD block, to paste into WordPress if wanted. */
  faqSchema: z.string().default(""),
  sourcesHtml: z.string().default(""),
  images: z.array(ImageIdeaSchema),
  /** Older pages of the website on the same topic that should link to this article once it is published. */
  inbound: z.array(z.object({ title: z.string(), url: z.string(), anchor: z.string() })).default([]),
  /** Articles of the same topic written in this tool: they link to each other when published. */
  cluster: z.array(z.object({ id: z.number(), keyword: z.string(), approved: z.boolean() })).default([]),
});
export type ExportPackage = z.infer<typeof ExportPackageSchema>;

const ClosingLinkSchema = z.object({ title: z.string(), url: z.string(), official: z.boolean().default(false) });
/** What stands under the FAQ: same-topic pages of the website and the sources read for the article. */
export const ArticleClosingSchema = z.object({
  sources: z.array(ClosingLinkSchema),
});
export type ArticleClosing = z.infer<typeof ArticleClosingSchema>;

/** Names of the events the writer streams. */
export const WRITING_EVENTS = ["status", "section_start", "delta", "section_end", "report", "proposal", "refined", "done", "error"] as const;
export type WritingEvent = (typeof WRITING_EVENTS)[number];

/** Saving the article answers the same way as saving the outline. */
export const OutlineSavedSchema = z.object({ versionId: z.number(), report: RuleReportSchema });
export const OutlineProposalSchema = z.object({ proposal: OutlineDocSchema, report: RuleReportSchema });
export type OutlineProposal = z.infer<typeof OutlineProposalSchema>;

export const OutlineChatTurnSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string(),
});
export type OutlineChatTurn = z.infer<typeof OutlineChatTurnSchema>;

export const OutlineChatResponseSchema = z.object({
  reply: z.string(),
  proposal: OutlineDocSchema.nullable(),
  report: RuleReportSchema.nullable(),
});
export type OutlineChatResponse = z.infer<typeof OutlineChatResponseSchema>;

export const DraftChatResponseSchema = z.object({
  reply: z.string(),
  proposal: DraftDocSchema.nullable(),
  report: RuleReportSchema.nullable(),
});
export type DraftChatResponse = z.infer<typeof DraftChatResponseSchema>;

export const AiModelSelectionSchema = z.object({
  providerId: z.string().trim().min(1).max(80),
  model: z.string().trim().min(1).max(160),
});
export type AiModelSelection = z.infer<typeof AiModelSelectionSchema>;

export const WritingModelProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  models: z.array(z.string()),
});

export const WritingModelsResponseSchema = z.object({
  defaultPlanning: z.string(),
  defaultWriting: z.string(),
  providers: z.array(WritingModelProviderSchema),
});
export type WritingModelsResponse = z.infer<typeof WritingModelsResponseSchema>;

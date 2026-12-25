import { z } from "zod";
import { IntentSchema } from "./handoff.schema";

export const LevelSchema = z.enum(["H", "B", "W"]);

export const FindingTargetFieldSchema = z.enum([
  "title",
  "h1",
  "meta",
  "slug",
  "intro",
  "heading",
  "section",
  "faqQuestion",
  "faqAnswer",
]);

export const FindingTargetSchema = z
  .object({
    field: FindingTargetFieldSchema,
    index: z.number().int().nonnegative().optional(),
    start: z.number().int().nonnegative(),
    end: z.number().int().positive(),
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    context: z.object({ before: z.string().max(64), after: z.string().max(64) }),
  })
  .superRefine((target, ctx) => {
    const indexed = ["heading", "section", "faqQuestion", "faqAnswer"].includes(
      target.field,
    );
    if (indexed && target.index === undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["index"],
        message: "Trường này cần chỉ số mục",
      });
    if (!indexed && target.index !== undefined)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["index"],
        message: "Trường này không nhận chỉ số mục",
      });
    if (target.end <= target.start)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["end"],
        message: "Khoảng target phải có độ dài dương",
      });
  });
export type FindingTarget = z.infer<typeof FindingTargetSchema>;

export const FindingSchema = z.object({
  ruleId: z.string(),
  level: LevelSchema,
  quote: z.string().optional(),
  message: z.string(),
  target: FindingTargetSchema.optional(),
});
export type FindingDto = z.infer<typeof FindingSchema>;

export const RuleReportSchema = z.object({
  ruleSetVersion: z.string(),
  passed: z.boolean(),
  findings: z.array(FindingSchema),
  /** The AI judge read this exact text and answered. */
  judged: z.boolean().optional(),
});
export type RuleReportDto = z.infer<typeof RuleReportSchema>;

const SectionSchema = z.object({
  heading: z.string(),
  level: z.union([z.literal(2), z.literal(3)]),
  text: z.string(),
  sourceIds: z.array(z.string()).default([]),
});

export const ArticleDraftSchema = z.object({
  title: z.string().default(""),
  /** On-page article H1 heading (separate from SEO title; falls back to `title` when omitted/empty). */
  h1: z.string().optional(),
  meta: z.string().default(""),
  slug: z.string().default(""),
  focusKeyword: z.string().min(1),
  secondary: z.record(z.string(), z.array(z.string())).default({}),
  intro: z.string().default(""),
  sections: z.array(SectionSchema).min(1),
  /** Outlines saved before the writing v2 carry cited sentences; kept so old drafts still open. */
  claims: z
    .array(z.object({ sentence: z.string(), sourceId: z.string() }))
    .default([]),
});

export const PlannedLinkTargetSchema = z.object({
  targetId: z.string().min(1),
  title: z.string().min(1),
  url: z.string().url(),
  kind: z.enum(["post", "page", "product", "external"]),
  summary: z.string().optional(),
  purpose: z.string().optional(),
  evidenceId: z.string().optional(),
});

const OutlineSectionData = z.object({
  heading: z.string(),
  level: z.union([z.literal(2), z.literal(3)]),
  /** One sentence: the question this section answers for the reader. Replaces `goal`. */
  angle: z.string(),
  mustCover: z.array(z.string()).default([]),
  secondary: z.array(z.string()),
  terms: z.array(z.string()).default([]),
  needsData: z.array(z.string()).default([]),
  /** Legacy inputs of outlines saved before the angle; accepted, dropped when the writer saves. */
  goal: z.string().optional(),
  sourceIds: z.array(z.string()).optional(),
  linkTargets: z.array(PlannedLinkTargetSchema).max(2).optional(),
  targetWords: z.number().int().positive(),
  covers: z.array(z.string()).optional(),
  differentiator: z.boolean().optional(),
  /** How the section is laid out; absent means plain paragraphs. */
  format: z.enum(["doan", "bang", "danh_sach", "cac_buoc"]).optional(),
  /** The intent this section serves; only set when the article has several intents. */
  intent: IntentSchema.optional(),
});

/** An old section carries its aim in `goal`; reading it back fills `angle` from it. */
export const OutlineSectionSchema = z.preprocess((value) => {
  if (value && typeof value === "object" && !("angle" in value) && typeof (value as { goal?: unknown }).goal === "string") {
    return { ...(value as object), angle: (value as { goal: string }).goal };
  }
  return value;
}, OutlineSectionData);

export const OutlineSchema = z.object({
  titles: z.tuple([z.string(), z.string(), z.string()]),
  /** On-page H1 heading; distinct phrasing from Title SEO while keeping the same intent/keyword. */
  h1: z.string().optional(),
  meta: z.string(),
  slug: z.string(),
  focusKeyword: z.string(),
  sections: z.array(OutlineSectionSchema),
  faq: z.array(z.string()),
  /** Who reads the article and where they are in their decision. */
  reader: z.string().default(""),
  /** What the reader can do or decide after reading. */
  articleGoal: z.string().default(""),
  /** Entities and attributes the article must mention. */
  entities: z.array(z.string()).default([]),
});

const SourceSchema = z.object({
  id: z.string(),
  text: z.string(),
  internal: z.boolean().optional(),
  confidential: z.boolean().optional(),
});

/** One keyword of the article's keyword set, with where it came from. */
export const KeywordItemSchema = z.object({
  keyword: z.string(),
  source: z.enum(["seed", "paa", "suggest", "competitor", "heading", "ai", "user"]),
  volume: z.number().int().nullable().default(null),
});
export type KeywordItem = z.infer<typeof KeywordItemSchema>;

/** The article's keyword set: long-tail, LSI and semantic phrases. */
export const KeywordSetSchema = z.object({
  longTail: z.array(KeywordItemSchema).default([]),
  lsi: z.array(KeywordItemSchema).default([]),
  semantic: z.array(KeywordItemSchema).default([]),
});
export type KeywordSet = z.infer<typeof KeywordSetSchema>;

/** How an article with several intents is laid out: one block per intent, or mixed through every section. */
export const IntentLayoutSchema = z.enum(["blocks", "mixed"]);
export type IntentLayout = z.infer<typeof IntentLayoutSchema>;
export const MAX_INTENTS = 3;

/** One to three different intents; the first is the main one. */
export const IntentListSchema = z
  .array(IntentSchema)
  .min(1)
  .max(MAX_INTENTS)
  .refine((list) => new Set(list).size === list.length, { message: "Mỗi ý định tìm kiếm chỉ chọn một lần" });

const OutlineBriefObject = z.object({
  intent: z.enum([
    "informational",
    "commercial",
    "transactional",
    "navigational",
  ]),
  /** Main intent first. A brief from before several intents has none: it is `[intent]`. */
  intents: IntentListSchema.optional(),
  intentLayout: IntentLayoutSchema.default("blocks"),
  pageType: z.enum(["blog", "product"]),
  requiredIdeas: z
    .array(z.object({ id: z.string(), text: z.string() }))
    .default([]),
  paa: z.array(z.string()).default([]),
  secondaryKeywords: z.array(z.string()).default([]),
  competitorWordCounts: z.array(z.number().positive()).default([]),
  usedFocusKeywords: z
    .array(z.object({ keyword: z.string(), url: z.string() }))
    .default([]),
  lockedHeadings: z.array(z.string()).default([]),
  hasContactChannel: z.boolean().default(false),
  keywordSet: KeywordSetSchema.prefault({}),
  /** H2/H3 headings of the top pages, for the planner. */
  competitorHeadings: z.array(z.string()).default([]),
  /** "Thông tin của Hupuna cho bài này": the only source for level-3 facts. */
  facts: z.string().default(""),
  /** Product documents picked for the article (file names, without .md). */
  references: z.array(z.string()).default([]),
});
export const OutlineBriefSchema = OutlineBriefObject.transform((brief) => ({
  ...brief,
  intents: brief.intents ?? [brief.intent],
}));

export const OutlineCheckRequestSchema = z.object({
  outline: OutlineSchema,
  brief: OutlineBriefSchema,
  /** Accepted, no longer read by the outline rules. */
  sources: z.array(SourceSchema).default([]),
  facts: z.string().default(""),
  catalogText: z.string().default(""),
  useJudge: z.boolean().default(false),
});

/** A link chosen for the article, kept beside the text: sectionIndex -1 is the intro. */
export const DraftLinkSchema = z.object({
  sectionIndex: z.number().int().min(-1),
  anchor: z.string().min(1),
  url: z.string().min(1),
  kind: z.enum(["internal", "external"]),
  sectionId: z.string().min(1).optional(),
  targetId: z.string().min(1).optional(),
  title: z.string().optional(),
  quote: z.string().min(1).optional(),
  /** UTF-16 offsets in the exact text version that carried this anchor. */
  start: z.number().int().nonnegative().optional(),
  end: z.number().int().positive().optional(),
  versionId: z.number().int().positive().optional(),
}).superRefine((link, ctx) => {
  if ((link.start === undefined) !== (link.end === undefined) || (link.start !== undefined && link.end! <= link.start)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["end"], message: "Vị trí anchor không hợp lệ" });
  }
});
export type DraftLink = z.infer<typeof DraftLinkSchema>;

export const ArticleCheckRequestSchema = z.object({
  draft: ArticleDraftSchema,
  outline: OutlineSchema.optional(),
  /** Accepted, no longer read by the article rules. */
  sources: z.array(SourceSchema).default([]),
  facts: z.string().default(""),
  catalogText: z.string().default(""),
  /** What the tool read on ranking and foreign pages: only tells the reviewer whether a figure has a source, never allows it. */
  readingText: z.string().default(""),
  /** The terms assigned to each draft section, for coverage rules. */
  terms: z.array(z.array(z.string())).default([]),
  longTail: z.array(z.string()).default([]),
  voiceSample: z.string().optional(),
  competitorTexts: z.array(z.string()).default([]),
  /** Links picked for the article; the link rules read only those whose anchor is still in its section. */
  links: z.array(DraftLinkSchema).default([]),
  /** FAQ content is checked and targeted alongside the article draft. */
  faq: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
  useJudge: z.boolean().default(false),
  /** Run the judge even when code rules already block (approval needs its answer). */
  forceJudge: z.boolean().default(false),
});
export type ArticleCheckRequest = z.infer<typeof ArticleCheckRequestSchema>;

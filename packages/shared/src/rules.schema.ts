import { z } from "zod";

export const LevelSchema = z.enum(["H", "B", "W"]);

export const FindingSchema = z.object({
  ruleId: z.string(),
  level: LevelSchema,
  quote: z.string().optional(),
  message: z.string(),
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
  meta: z.string().default(""),
  slug: z.string().default(""),
  focusKeyword: z.string().min(1),
  secondary: z.record(z.string(), z.array(z.string())).default({}),
  intro: z.string().default(""),
  sections: z.array(SectionSchema).min(1),
  claims: z
    .array(z.object({ sentence: z.string(), sourceId: z.string() }))
    .default([]),
});

const OutlineSectionSchema = z.object({
  heading: z.string(),
  level: z.union([z.literal(2), z.literal(3)]),
  goal: z.string(),
  secondary: z.array(z.string()),
  sourceIds: z.array(z.string()),
  targetWords: z.number().int().positive(),
  covers: z.array(z.string()).optional(),
  differentiator: z.boolean().optional(),
});

export const OutlineSchema = z.object({
  titles: z.tuple([z.string(), z.string(), z.string()]),
  meta: z.string(),
  slug: z.string(),
  focusKeyword: z.string(),
  sections: z.array(OutlineSectionSchema),
  faq: z.array(z.string()),
});

const SourceSchema = z.object({
  id: z.string(),
  text: z.string(),
  internal: z.boolean().optional(),
  confidential: z.boolean().optional(),
});

export const OutlineBriefSchema = z.object({
  intent: z.enum([
    "informational",
    "commercial",
    "transactional",
    "navigational",
  ]),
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
});

export const OutlineCheckRequestSchema = z.object({
  outline: OutlineSchema,
  brief: OutlineBriefSchema,
  sources: z.array(SourceSchema).default([]),
  useJudge: z.boolean().default(false),
});

export const ArticleCheckRequestSchema = z.object({
  draft: ArticleDraftSchema,
  outline: OutlineSchema.optional(),
  sources: z.array(SourceSchema).default([]),
  voiceSample: z.string().optional(),
  competitorTexts: z.array(z.string()).default([]),
  useJudge: z.boolean().default(false),
  /** Run the judge even when code rules already block (approval needs its answer). */
  forceJudge: z.boolean().default(false),
});
export type ArticleCheckRequest = z.infer<typeof ArticleCheckRequestSchema>;

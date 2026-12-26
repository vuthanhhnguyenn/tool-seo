import { z } from "zod";
import { WritingStyleSchema } from "./writing.schema";

export const PipelineItemStageSchema = z.enum([
  "picked",
  "analyzing_competitor",
  "competitor_ready",
  "writing",
  "done",
]);
export type PipelineItemStage = z.infer<typeof PipelineItemStageSchema>;

export const PipelineItemSchema = z.object({
  clusterId: z.number().int().positive(),
  focusKeyword: z.string().min(1).max(200),
  clusterKeywords: z.array(z.string()).default([]),
  targetKind: z.enum(["new", "existing"]).default("new"),
  sourceUrl: z.string().nullable().default(null),
  competitorRunId: z.number().int().positive().nullable().default(null),
  competitorJobId: z.string().nullable().default(null),
  selectedOptionId: z.string().nullable().default(null),
  articleId: z.number().int().positive().nullable().default(null),
  stage: PipelineItemStageSchema.default("picked"),
  updatedAt: z.string(),
});
export type PipelineItem = z.infer<typeof PipelineItemSchema>;

/** How a pipeline that starts from one researched keyword runs by itself. */
export const PipelineAutoSchema = z.object({
  /** `outline` stops at the outline for a person to review; `draft` writes the whole article. */
  until: z.enum(["outline", "draft"]),
  pageType: z.enum(["blog", "product"]).default("blog"),
  /** The kind of article, see ARTICLE_FRAMES. */
  frame: WritingStyleSchema.shape.frame,
  /** What only Hupuna knows, typed with the keyword. Goes into the article as its own facts. */
  facts: z.string().trim().max(2000).default(""),
});
export type PipelineAuto = z.infer<typeof PipelineAutoSchema>;

/** The only item of a pipeline that has no keyword research, so no cluster. */
export const DIRECT_CLUSTER_ID = 1;

export const SeoPipelineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  /** Null when the keyword was typed in, already researched elsewhere. */
  researchRunId: z.number().int().positive().nullable(),
  auto: PipelineAutoSchema.nullable().default(null),
  items: z.array(PipelineItemSchema).default([]),
  createdBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SeoPipeline = z.infer<typeof SeoPipelineSchema>;

const PipelineNameSchema = z.string().trim().min(1, "Nhập tên quy trình").max(200);
export const CreatePipelineSchema = z.union([
  z.object({
    name: PipelineNameSchema,
    researchRunId: z.number().int().positive(),
  }),
  z.object({
    name: PipelineNameSchema,
    focusKeyword: z.string().trim().min(1, "Nhập từ khóa chính").max(200),
    keywords: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    auto: PipelineAutoSchema,
    /** A finished reading of this keyword: the pipeline goes straight to the outline. */
    competitorRunId: z.number().int().positive().nullable().default(null),
  }),
]);
export type CreatePipeline = z.infer<typeof CreatePipelineSchema>;

export const AddPipelineItemSchema = z.object({
  clusterId: z.number().int().positive(),
  focusKeyword: z.string().trim().min(1).max(200),
  clusterKeywords: z.array(z.string().trim().min(1)).max(50).default([]),
  targetKind: z.enum(["new", "existing"]).default("new"),
  sourceUrl: z.string().nullable().optional(),
});
export type AddPipelineItem = z.infer<typeof AddPipelineItemSchema>;

export const UpdatePipelineItemSchema = z.object({
  clusterKeywords: z.array(z.string().trim().min(1)).max(50).optional(),
  competitorRunId: z.number().int().positive().nullable().optional(),
  competitorJobId: z.string().nullable().optional(),
  selectedOptionId: z.string().nullable().optional(),
  articleId: z.number().int().positive().nullable().optional(),
  stage: PipelineItemStageSchema.optional(),
});
export type UpdatePipelineItem = z.infer<typeof UpdatePipelineItemSchema>;

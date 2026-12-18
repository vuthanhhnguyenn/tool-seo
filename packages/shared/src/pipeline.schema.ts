import { z } from "zod";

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

export const SeoPipelineSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1).max(200),
  researchRunId: z.number().int().positive(),
  items: z.array(PipelineItemSchema).default([]),
  createdBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type SeoPipeline = z.infer<typeof SeoPipelineSchema>;

export const CreatePipelineSchema = z.object({
  name: z.string().trim().min(1, "Nhập tên quy trình").max(200),
  researchRunId: z.number().int().positive(),
});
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

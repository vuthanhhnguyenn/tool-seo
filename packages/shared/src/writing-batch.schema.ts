import { z } from "zod";

export const WritingBatchToneSchema = z.enum([
  "tu_van",
  "chuyen_gia",
  "than_thien",
  "thuyet_phuc",
]);

const usd = z.number().nonnegative().refine(
  (value) => Math.abs(value * 1_000_000 - Math.round(value * 1_000_000)) < 0.00001,
  "USD amount supports at most six decimal places",
);

export const WritingBatchTopicSchema = z.object({
  keyword: z.string().trim().min(1).max(200),
  clusterId: z.number().int().positive().optional(),
  notes: z.string().max(2000).default(""),
  snapshotId: z.string().regex(/^snap_[a-f0-9]{32}$/).optional(),
});

export const WritingBatchSelectionSchema = z.object({
  mode: z.enum(["mock", "live"]).default("mock"),
  topics: z.array(WritingBatchTopicSchema).min(1).max(2),
  voices: z.array(WritingBatchToneSchema).min(1).max(2).default(["tu_van"]),
}).superRefine((selection, ctx) => {
  if (new Set(selection.voices).size !== selection.voices.length) {
    ctx.addIssue({ code: "custom", path: ["voices"], message: "Giọng văn không được lặp" });
  }

  const topicKeys = selection.topics.map(({ keyword, clusterId }) =>
    `${clusterId ?? "manual"}:${keyword.toLocaleLowerCase("vi-VN")}`,
  );
  if (new Set(topicKeys).size !== topicKeys.length) {
    ctx.addIssue({ code: "custom", path: ["topics"], message: "Chủ đề không được lặp" });
  }

  if (selection.mode === "live") {
    const snapshotIds = selection.topics.map(({ snapshotId }) => snapshotId).filter(Boolean);
    if (new Set(snapshotIds).size !== snapshotIds.length) {
      ctx.addIssue({ code: "custom", path: ["topics"], message: "Snapshot không được dùng lặp lại" });
    }
    selection.topics.forEach((topic, index) => {
      if (!topic.snapshotId) {
        ctx.addIssue({ code: "custom", path: ["topics", index, "snapshotId"], message: "Live cần snapshot đã lưu" });
      }
    });
  }
});

export const WritingBatchCreateSchema = WritingBatchSelectionSchema.extend({
  requestId: z.string().uuid(),
  confirmation: z.object({
    estimateVersion: z.string().regex(/^[a-f0-9]{64}$/),
    costCap: usd,
  }),
}).superRefine((create, ctx) => {
  if (create.mode === "mock" && create.confirmation.costCap !== 0) {
    ctx.addIssue({ code: "custom", path: ["confirmation", "costCap"], message: "Mock không có chi phí" });
  }
});

export const WritingBatchRetrySchema = z.object({
  articleIds: z.array(z.number().int().positive()).min(1).max(4),
});

export const WritingBatchCapabilitiesSchema = z.object({
  mode: z.literal("mock"),
  canRun: z.boolean(),
  reason: z.string().nullable().optional(),
  live: z.object({ canRun: z.boolean(), reason: z.string().nullable().optional() }).optional(),
});

const WritingBatchPreviewBaseSchema = z.object({
  estimateVersion: z.string().regex(/^[a-f0-9]{64}$/),
  topicCount: z.number().int().nonnegative(),
  articleCount: z.number().int().nonnegative(),
  sources: z.object({
    clusterTopics: z.number().int().nonnegative(),
    keywordTopics: z.number().int().nonnegative(),
    externalLookups: z.literal(0),
  }),
  cost: z.string(),
  source: z.string(),
  canRun: z.boolean(),
  reason: z.string(),
});

export const WritingBatchPreviewSchema = z.discriminatedUnion("mode", [
  WritingBatchPreviewBaseSchema.extend({
    mode: z.literal("mock"),
    estimatedCost: z.literal(0),
    currency: z.literal("USD"),
    costCap: z.literal(0),
    priceStatus: z.literal("disabled"),
  }),
  WritingBatchPreviewBaseSchema.extend({
    mode: z.literal("live"),
    estimatedCost: usd,
    currency: z.literal("USD"),
    costCap: usd,
    priceStatus: z.enum(["known", "unavailable"]),
  }),
]);

export type WritingBatchTone = z.infer<typeof WritingBatchToneSchema>;
export type WritingBatchTopic = z.infer<typeof WritingBatchTopicSchema>;
export type WritingBatchSelection = z.infer<typeof WritingBatchSelectionSchema>;
export type WritingBatchCreate = z.infer<typeof WritingBatchCreateSchema>;
export type WritingBatchRetry = z.infer<typeof WritingBatchRetrySchema>;
export type WritingBatchPreview = z.infer<typeof WritingBatchPreviewSchema>;

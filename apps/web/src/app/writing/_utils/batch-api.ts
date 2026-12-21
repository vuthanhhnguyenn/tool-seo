import { WritingBatchToneSchema, TopicSnapshotSchema, WritingBatchPreviewSchema, type WritingBatchPreview, type WritingBatchSelectionSchema } from "@seo/shared";
import { z } from "zod";
import { callBe } from "@/lib/be-client";
import { anything, jsonBody } from "@/lib/use-load";

const CreatedBatch = z.object({ batchId: z.string().min(1), mode: z.enum(["mock", "live"]) });
type BatchSelectionInput = z.input<typeof WritingBatchSelectionSchema>;
const FrozenOutline = TopicSnapshotSchema.pick({ snapshotId: true, focusKeyword: true });
const OutlineDetail = z.object({
  status: z.string(),
  outlineVersionId: z.number().int().positive().nullish(),
  mode: z.string().nullish(),
  draft: z.object({ generationMode: z.string().nullish() }).nullish(),
});

export const hasApprovedBatchOutline = (status: string) => ["writing", "draft", "approved"].includes(status);

export async function loadBatchOutline(articleId: number) {
  const path = `writing/articles/${articleId}`;
  const { outlineVersionId, status, mode, draft } = await callBe(OutlineDetail, path);
  if (mode === "mock" || draft?.generationMode === "mock") {
    throw new Error("Chọn một bài có dàn ý đã duyệt ngoài các bài mock.");
  }
  if (!outlineVersionId || !hasApprovedBatchOutline(status)) {
    throw new Error("Duyệt dàn ý của bài viết này trước khi chạy Live.");
  }
  const { focusKeyword, snapshotId } = await callBe(
    FrozenOutline, `${path}/outline/snapshot`, jsonBody("POST", { outlineVersionId }),
  );
  return { keyword: focusKeyword, snapshotId };
}

export function canConfirmBatch(selection: BatchSelectionInput, preview: WritingBatchPreview) {
  return preview.canRun && preview.mode === (selection.mode ?? "mock") && (
    preview.mode === "mock"
    || (preview.priceStatus === "known" && preview.currency === "USD" && preview.costCap > 0)
  );
}

export const writingBatchPath = (batchId: string) => `writing-batches/${encodeURIComponent(batchId)}`;

export function previewWritingBatch(selection: BatchSelectionInput) {
  return callBe(WritingBatchPreviewSchema, "writing-batches/preview", jsonBody("POST", selection));
}

export async function createWritingBatch(selection: BatchSelectionInput, preview: WritingBatchPreview, requestId: string) {
  if (!canConfirmBatch(selection, preview)) throw new Error("Chưa thể xác nhận dự toán cho lượt viết này.");
  return callBe(CreatedBatch, "writing-batches", jsonBody("POST", {
    ...selection,
    requestId,
    confirmation: { estimateVersion: preview.estimateVersion, costCap: preview.costCap },
  }));
}

export function cancelWritingBatch(batchId: string) {
  return callBe(anything, `${writingBatchPath(batchId)}/cancel`, jsonBody("POST", {}));
}

export function retryWritingBatchArticle(batchId: string, articleId: number) {
  return callBe(anything, `${writingBatchPath(batchId)}/retry`, jsonBody("POST", { articleIds: [articleId] }));
}

export const batchStatuses = {
  preparing: "Đang chuẩn bị",
  queued: "Đang chờ",
  running: "Đang viết",
  ready: "Cần duyệt",
  completed: "Đã hoàn tất",
  partial: "Hoàn tất một phần",
  failed: "Lỗi",
  cancelled: "Đã hủy",
} as const;

const BatchState = z.enum(["preparing", "queued", "running", "completed", "partial", "failed", "cancelled"]);
const ArticleState = z.enum(["preparing", "queued", "running", "ready", "failed", "cancelled"]);

export const BatchStatusSchema = z.object({
  batchId: z.string(),
  mode: z.enum(["mock", "live"]),
  status: BatchState,
  reason: z.string().nullable(),
  canCancel: z.boolean(),
  budget: z.object({
    currency: z.literal("USD"),
    actualCost: z.number().nonnegative().nullish(),
    costCap: z.number().nonnegative(),
  }).optional(),
  groups: z.array(z.object({
    groupId: z.string(),
    keyword: z.string(),
    approvedArticleId: z.number().int().positive().nullable(),
    articles: z.array(z.object({
      articleId: z.number().int().positive(),
      tone: WritingBatchToneSchema,
      status: ArticleState,
      completedSections: z.number().int().nonnegative(),
      totalSections: z.number().int().nonnegative(),
      reason: z.string().optional(),
      openUrl: z.string(),
      canRetry: z.boolean(),
    })),
  })),
});

export type BatchDetail = z.infer<typeof BatchStatusSchema>;


export const WritingBatchListSchema = z.object({
  batches: z.array(BatchStatusSchema),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
  hasActive: z.boolean(),
});
export const writingBatchListPath = (limit = 10, offset = 0, query = "") => {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (query) params.set("q", query);
  return `writing-batches?${params.toString()}`;
};
export const isBatchActive = (status: string) => ["preparing", "queued", "running"].includes(status);

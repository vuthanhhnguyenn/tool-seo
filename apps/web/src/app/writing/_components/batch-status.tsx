"use client";

import { WritingBatchToneSchema } from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import { errorMessage } from "@/lib/be-client";
import { useLoad } from "@/lib/use-load";
import { button, Card, Problem, Spinner } from "../../_components/ui";
import { cancelWritingBatch, retryWritingBatchArticle, writingBatchPath } from "../_utils/batch-api";
import { BatchTopics, type BatchTopicRow } from "./batch-topics";
import { TONES } from "./style-fields";

const statuses = {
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

const BatchStatusSchema = z.object({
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

const active = (status: keyof typeof statuses) => status === "preparing" || status === "queued" || status === "running";
const batchRunning = (batch: BatchDetail) => active(batch.status);

export function batchTopicRows(batch: BatchDetail): BatchTopicRow[] {
  return batch.groups.map(({ groupId, keyword, approvedArticleId, articles }) => {
    const status = approvedArticleId != null ? "approved"
      : articles.some((article) => active(article.status)) ? "writing"
        : articles.some((article) => article.status === "failed" || article.status === "cancelled") ? "attention"
          : "review";
    return {
      id: groupId, keyword, status,
      variants: articles.map((article) => {
        const href = `/writing/${article.articleId}`;
        return {
          key: article.tone,
          label: TONES[article.tone],
          status: statuses[article.status],
          progress: `${article.completedSections}/${article.totalSections} mục`,
          href: article.status === "ready" && article.openUrl === href ? href : undefined,
          error: article.reason,
          retry: article.status === "failed" && article.canRetry,
        };
      }),
    };
  });
}

export function BatchStatus({ batchId }: { batchId: string }) {
  const path = writingBatchPath(batchId);
  const { data, error, reload } = useLoad(BatchStatusSchema, path);
  const [pending, setPending] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const acting = useRef(false);

  useEffect(() => {
    if (!data || !batchRunning(data) || error || pending) return;
    const timer = setTimeout(reload, 2000);
    return () => clearTimeout(timer);
  }, [data, error, pending, reload]);

  async function mutate(action: () => Promise<unknown>) {
    if (acting.current) return;
    acting.current = true;
    setPending(true);
    try {
      await action();
    } finally {
      reload();
      acting.current = false;
      setPending(false);
    }
  }

  async function cancel() {
    setCancelError("");
    try {
      await mutate(() => cancelWritingBatch(batchId));
    } catch (cause) {
      setCancelError(errorMessage(cause));
    }
  }

  if (!data) return error ? <Problem message={error} retry={reload} /> : <Spinner />;
  return (
    <>
      <Card title="Tiến độ lượt viết">
        <p role="status">
          {statuses[data.status]} · {data.mode === "mock" ? "Chi phí 0 USD (mock)" : "Live"}
          {data.mode === "live" && (data.budget?.actualCost == null
            ? " · Chưa có chi phí thực tế"
            : ` · Chi phí thực tế ${data.budget.actualCost} ${data.budget.currency}`)}
          {data.mode === "live" && data.budget && ` · Trần ${data.budget.costCap} ${data.budget.currency}`}
        </p>
        {data.reason && <p className="hint">{data.reason}</p>}
        {data.canCancel && (
          <button type="button" className={`${button} self-start`} disabled={pending || !!error} onClick={() => void cancel()}>
            Hủy phần chưa xong
          </button>
        )}
        {error && <Problem message={error} retry={reload} />}
        {cancelError && <Problem message={cancelError} />}
      </Card>
      <BatchTopics topics={batchTopicRows(data)} actionsDisabled={pending || !!error} onRetry={async (topicId, tone) => {
        const article = data.groups.find(({ groupId }) => groupId === topicId)?.articles.find((row) => row.tone === tone);
        if (!article?.canRetry || article.status !== "failed") return;
        const { articleId } = article;
        await mutate(() => retryWritingBatchArticle(batchId, articleId));
      }} />
    </>
  );
}

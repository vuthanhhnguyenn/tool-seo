"use client";

import Link from "next/link";
import { CompetitorRunsResponseSchema, RunSchema } from "@seo/shared";
import { z } from "zod";
import { useLoad } from "@/lib/use-load";
import { EmptyState, button, Card, Problem } from "./ui";
import { StatusBadge } from "./status";
import { statusInfo } from "../_utils/status.util";
import { WritingSummarySchema } from "../writing/_utils/article-contract";

const ArticlePageSchema = z.object({
  items: WritingSummarySchema.array(),
  total: z.number(),
});

const ResearchPageSchema = z.object({
  items: RunSchema.array(),
  total: z.number(),
});

const BatchListSchema = z.object({
  batches: z.array(
    z.object({
      batchId: z.string(),
      status: z.string(),
      mode: z.string().optional(),
    }),
  ),
  total: z.number().optional(),
});

const RUNNING_BATCH = new Set(["preparing", "queued", "running"]);

export function HomeDashboard() {
  const articles = useLoad(ArticlePageSchema, "writing/articles?limit=20&offset=0");
  const runs = useLoad(ResearchPageSchema, "research/runs?limit=20&offset=0");
  const competitors = useLoad(CompetitorRunsResponseSchema, "competitors/runs?limit=5&offset=0");
  const batches = useLoad(BatchListSchema, "writing-batches?limit=10&offset=0");

  const list = articles.data?.items ?? [];
  const articleTotal = articles.data?.total ?? list.length;
  const draftCount = list.filter((a) => a.status === "draft").length;
  const approvedCount = list.filter((a) => a.status === "approved").length;
  const recentArticles = [...list]
    .sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt))
    .slice(0, 5);

  const researchList = runs.data?.items ?? [];
  const researchTotal = runs.data?.total ?? researchList.length;
  const researchDone = researchList.filter((r) => r.status === "done").length;

  const competitorTotal = competitors.data?.total ?? 0;
  const recentCompetitors = competitors.data?.items ?? [];

  const batchList = batches.data?.batches ?? [];
  const batchTotal = batches.data?.total ?? batchList.length;
  const runningBatches = batchList.filter((b) => RUNNING_BATCH.has(b.status)).length;

  const topError = articles.error ?? runs.error;

  return (
    <div className="flex flex-col gap-5">
      {topError && (
        <Problem
          message={topError}
          retry={() => {
            articles.reload();
            runs.reload();
            competitors.reload();
            batches.reload();
          }}
        />
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          href="/writing"
          label="Bài viết SEO"
          value={articleTotal}
          detail={`${draftCount} bản nháp · ${approvedCount} đã duyệt (20 bài mới nhất)`}
        />
        <MetricCard
          href="/research"
          label="Nghiên cứu từ khóa"
          value={researchTotal}
          detail={`${researchDone}/${researchList.length} lượt gần nhất xong`}
        />
        <MetricCard
          href="/competitors"
          label="Nghiên cứu đối thủ"
          value={competitorTotal}
          detail={
            competitors.error
              ? "Không tải được số liệu"
              : `${recentCompetitors.filter((r) => r.status === "done").length}/${recentCompetitors.length} lượt gần nhất xong`
          }
        />
        <MetricCard
          href="/writing/batches"
          label="Lô viết bài"
          value={batchTotal}
          detail={
            batches.error
              ? "Xem ở mục Viết theo lô"
              : runningBatches > 0
                ? `${runningBatches} lô đang chạy`
                : "Viết nhiều bài cùng lúc"
          }
        />
      </div>

      <Card title="Bước tiếp theo">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">Đi theo quy trình chuẩn SEO của Hupuna</p>
            <p className="text-sm text-muted">
              Tìm từ khóa, đối chiếu đối thủ rồi tạo bài viết chuẩn thông số sản xuất.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href="/research" className="btn btn-primary">
              Nghiên cứu từ khóa
            </Link>
            <Link href="/competitors" className={button}>
              Nghiên cứu đối thủ
            </Link>
            <Link href="/writing/new" className={button}>
              Viết bài mới
            </Link>
            <Link href="/writing/batches" className={button}>
              Viết theo lô
            </Link>
          </div>
        </div>
      </Card>

      <Card title="Bài viết gần đây">
        {recentArticles.length === 0 ? (
          <EmptyState title="Chưa có bài viết" description="Bài viết mới sẽ xuất hiện tại đây." />
        ) : (
          <div className="overflow-x-auto">
            <table className="table">
              <thead>
                <tr>
                  <th>Từ khóa</th>
                  <th>Tiêu đề</th>
                  <th>Trạng thái</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {recentArticles.map((a) => (
                  <tr key={a.id}>
                    <td className="font-medium">{a.focusKeyword}</td>
                    <td>{a.title ?? <span className="text-muted">Chưa có tiêu đề</span>}</td>
                    <td>
                      <StatusBadge {...statusInfo("article", a.status)} />
                    </td>
                    <td className="text-right">
                      <Link href={`/writing/${a.id}`} className="text-accent hover:underline">
                        Mở
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function MetricCard({
  href,
  label,
  value,
  detail,
}: {
  href: string;
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <Link href={href} className="card flex flex-col gap-1 transition hover:border-accent/50">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums text-navy">{value.toLocaleString("vi-VN")}</p>
      <p className="text-xs text-muted">{detail}</p>
    </Link>
  );
}

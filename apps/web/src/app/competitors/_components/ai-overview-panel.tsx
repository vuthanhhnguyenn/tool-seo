"use client";

import type { CompetitorWorkspace, KeywordCandidateDto } from "@seo/shared";
import { useMemo } from "react";
import {
  IntentBreakdownBar,
  ScoreGauge,
} from "../../_components/topic-summary-ui";
import { computeOverviewMetrics } from "./overview-metrics";

export function AiOverviewPanel({
  workspace,
  candidates,
  enrichingVolume,
  onEnrichVolume,
  onGoTab,
  onSendToWriting,
}: {
  workspace: CompetitorWorkspace;
  candidates: KeywordCandidateDto[];
  enrichingVolume: boolean;
  onEnrichVolume: () => void;
  onGoTab: (tab: "competitors" | "candidates" | "outline" | "approved") => void;
  onSendToWriting: () => void;
}) {
  const m = useMemo(
    () => computeOverviewMetrics(workspace, candidates),
    [workspace, candidates],
  );

  const toneBadge =
    m.viabilityTone === "high"
      ? "bg-ok/8 text-ok border-ok/25"
      : m.viabilityTone === "moderate"
        ? "bg-warn/8 text-warn border-warn/25"
        : "bg-danger/8 text-danger border-danger/25";

  const diffBadge =
    m.serpDifficulty <= 35
      ? "bg-ok/8 text-ok"
      : m.serpDifficulty <= 65
        ? "bg-warn/8 text-warn"
        : "bg-danger/8 text-danger";

  const semanticSelectedCount = (
    workspace.semanticKeywords?.items ?? []
  ).filter((i) => i.selected).length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* LEFT COLUMN (2/3): Unified Executive KPI + Content Benchmark Card */}
      <section className="flex flex-col justify-between card lg:col-span-8">
        <div>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-on-accent">
              <svg
                viewBox="0 0 24 24"
                width="18"
                height="18"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <path
                  d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-text">
                  {workspace.run.researchMode === "domain" &&
                  workspace.run.secondaryKeywords[0]
                    ? workspace.run.secondaryKeywords[0]
                    : workspace.run.focusKeyword}
                </h2>
                <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-semibold text-on-accent">
                  {workspace.run.researchMode === "domain"
                    ? `Soi domain: ${workspace.run.focusKeyword}`
                    : "Chủ đề đối thủ"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-muted">
                {(workspace.domains?.length ?? 0) > 0
                  ? `${workspace.domains?.length ?? 0} website đối thủ · ${workspace.pages.length} trang từ Sitemap (${m.domainContentOverview.crawledPages} đã crawl sâu) · ${m.totalKeywords} từ khóa (${m.longTailCount} Long-tail)`
                  : `Tổng hợp từ Top ${workspace.pages.length} trang đối thủ · ${m.totalKeywords} từ khóa (${m.longTailCount} Long-tail)`}
              </p>
            </div>
          </div>

          {/* 4 Core KPIs */}
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-4 sm:grid-cols-4">
            {/* KPI 1: Real Volume */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Tổng Volume (miễn phí)
              </span>
              {m.totalVolume !== null ? (
                <>
                  <div className="mt-1 text-2xl font-semibold text-text">
                    {m.totalVolume.toLocaleString("vi-VN")}
                  </div>
                  <div className="mt-0.5 text-xs text-ok">
                    {m.volumeKnownCount} từ có dữ liệu
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-lg font-semibold text-muted">
                    Chưa có
                  </div>
                  <button
                    type="button"
                    disabled={enrichingVolume || m.totalKeywords === 0}
                    onClick={onEnrichVolume}
                    className="mt-0.5 w-fit text-left text-xs font-semibold text-accent hover:underline disabled:opacity-50"
                  >
                    {enrichingVolume ? "Đang lấy..." : "↻ Lấy Volume miễn phí"}
                  </button>
                </>
              )}
            </div>

            {/* KPI 2: SERP Difficulty */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Độ khó SERP
              </span>
              <div className="mt-1 text-2xl font-semibold text-text">
                {m.serpDifficulty}
                <span className="text-sm font-normal text-muted">/100</span>
              </div>
              <span
                className={`mt-0.5 w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${diffBadge}`}
              >
                {m.serpDifficultyLabel}
              </span>
            </div>

            {/* KPI 3: Hupuna Content Gap */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Content Gap vs Hupuna
              </span>
              {m.domainContentOverview.coverage.total > 0 ? (
                <>
                  <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-semibold">
                    <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                      Thiếu {m.domainContentOverview.coverage.missing}
                    </span>
                    {m.domainContentOverview.coverage.partial > 0 && (
                      <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                        1 phần {m.domainContentOverview.coverage.partial}
                      </span>
                    )}
                    <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                      Có {m.domainContentOverview.coverage.covered}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onGoTab("candidates")}
                    className="mt-1 w-fit text-left text-xs font-semibold text-accent hover:underline"
                  >
                    Lọc ở Từ khóa
                  </button>
                </>
              ) : (
                <>
                  <div className="mt-1 text-2xl font-semibold text-text">
                    {m.recommendedCount}
                    <span className="text-sm font-normal text-muted">
                      /{m.totalKeywords}
                    </span>
                  </div>
                  <span className="mt-0.5 text-xs text-muted">
                    Từ khóa Nên viết
                  </span>
                </>
              )}
            </div>

            {/* KPI 4: Intent Breakdown */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Phân bổ Intent
              </span>
              <IntentBreakdownBar items={m.intentBreakdown} />
            </div>
          </div>
        </div>

        {/* Compact 3-tile Competitor Content Benchmark Strip */}
        {workspace.pages.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-line pt-4 sm:grid-cols-3">
            <div className="rounded-xl border border-line bg-raised p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-muted">
                <span>Cơ cấu trang đối thủ</span>
                <button
                  type="button"
                  onClick={() => onGoTab("competitors")}
                  className="font-semibold text-accent hover:underline"
                >
                  Xem
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-semibold">
                {m.domainContentOverview.buckets.blog > 0 && (
                  <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                    Blog {m.domainContentOverview.buckets.blog}
                  </span>
                )}
                {m.domainContentOverview.buckets.product > 0 && (
                  <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                    SP {m.domainContentOverview.buckets.product}
                  </span>
                )}
                {m.domainContentOverview.buckets.category > 0 && (
                  <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                    DM {m.domainContentOverview.buckets.category}
                  </span>
                )}
                {m.domainContentOverview.buckets.other > 0 && (
                  <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                    Khác {m.domainContentOverview.buckets.other}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-raised p-3">
              <div className="text-xs font-medium text-muted">
                Mục tiêu độ dài &amp; heading
              </div>
              <div className="mt-1 text-sm font-semibold text-text">
                {m.wordCountStats
                  ? `~${m.wordCountStats.recommended.toLocaleString("vi-VN")} từ`
                  : "Chưa đủ dữ liệu"}
                {m.domainContentOverview.avgHeadingsPerPage !== null && (
                  <span className="font-normal text-muted">
                    {" "}
                    · {m.domainContentOverview.avgHeadingsPerPage} H2–H3/trang
                  </span>
                )}
              </div>
              {m.wordCountStats && (
                <div className="mt-0.5 text-xs text-muted">
                  Trung vị đối thủ:{" "}
                  {m.wordCountStats.median.toLocaleString("vi-VN")} từ
                </div>
              )}
            </div>

            <div className="rounded-xl border border-line bg-raised p-3">
              <div className="text-xs font-medium text-muted">
                Độ mới nội dung (90 ngày)
              </div>
              <div className="mt-1 text-sm font-semibold text-text">
                {m.domainContentOverview.lastmodKnownCount > 0 ? (
                  <>
                    {m.domainContentOverview.recent90DaysCount}
                    <span className="font-normal text-muted">
                      /{m.domainContentOverview.lastmodKnownCount} trang mới
                    </span>
                  </>
                ) : (
                  <span className="font-medium text-muted">
                    Chưa có thẻ lastmod
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-muted">
                {m.domainContentOverview.totalSitemapUrls > 0
                  ? `Đã đọc ${m.domainContentOverview.totalSitemapUrls.toLocaleString("vi-VN")} URL sitemap`
                  : `Từ ${workspace.pages.length} trang SERP`}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* RIGHT COLUMN (1/3): Compact Viability Score Gauge + Readiness + CTAs */}
      <aside className="flex flex-col justify-between card lg:col-span-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-text">
              Điểm cơ hội chủ đề
            </h3>
            <span className="rounded-full border bg-raised px-2.5 py-0.5 text-xs font-semibold text-text">
              {m.commercialBuyerPct}% thương mại
            </span>
          </div>

          <div className="mt-3">
            <ScoreGauge score={m.viabilityScore} tone={m.viabilityTone} />
            <div className="mt-2 flex justify-center">
              <span
                className={`rounded-full border px-3 py-0.5 text-xs font-semibold ${toneBadge}`}
              >
                {m.viabilityLabel}
              </span>
            </div>
          </div>

          <div className="mt-4 rounded-xl border border-line bg-raised px-3.5 py-2.5 text-xs">
            <div className="font-semibold text-text">
              {workspace.candidateStats.approved} từ khóa đã duyệt ·{" "}
              {semanticSelectedCount} LSI/Semantic
            </div>
            <div className="mt-0.5 text-muted">
              {workspace.referenceOutline
                ? "Đã có dàn ý tham khảo sẵn sàng chuyển sang Viết bài."
                : "Chạy Đánh giá đa AI để tự tổng hợp dàn ý tham khảo."}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onGoTab("outline")}
            className="btn btn-sm w-full"
          >
            {workspace.referenceOutline
              ? "Xem & chỉnh Dàn ý tham khảo"
              : "Lập Dàn ý tham khảo"}
          </button>
          <button
            type="button"
            onClick={onSendToWriting}
            className="btn btn-primary btn-sm w-full"
          >
            Chuyển sang Viết bài ngay
          </button>
        </div>
      </aside>
    </div>
  );
}

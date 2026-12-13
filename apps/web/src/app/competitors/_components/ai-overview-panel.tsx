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
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : m.viabilityTone === "moderate"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-red-50 text-red-800 border-red-200";

  const diffBadge =
    m.serpDifficulty <= 35
      ? "bg-emerald-50 text-emerald-700"
      : m.serpDifficulty <= 65
        ? "bg-amber-50 text-amber-800"
        : "bg-red-50 text-red-700";

  const semanticSelectedCount = (
    workspace.semanticKeywords?.items ?? []
  ).filter((i) => i.selected).length;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* LEFT COLUMN (2/3): Unified Executive KPI + Content Benchmark Card */}
      <section className="flex flex-col justify-between rounded-2xl border border-[#dfe8fb] bg-white p-5 shadow-xs lg:col-span-8">
        <div>
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0f1b3d] text-white">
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
                <h2 className="text-lg font-bold text-[#0f1b3d]">
                  {workspace.run.researchMode === "domain" &&
                  workspace.run.secondaryKeywords[0]
                    ? workspace.run.secondaryKeywords[0]
                    : workspace.run.focusKeyword}
                </h2>
                <span className="rounded-full bg-[#0f1b3d] px-2.5 py-0.5 text-xs font-semibold text-white">
                  {workspace.run.researchMode === "domain"
                    ? `Soi domain: ${workspace.run.focusKeyword}`
                    : "Chủ đề đối thủ"}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-[#53648c]">
                {(workspace.domains?.length ?? 0) > 0
                  ? `${workspace.domains?.length ?? 0} website đối thủ · ${workspace.pages.length} trang từ Sitemap (${m.domainContentOverview.crawledPages} đã crawl sâu) · ${m.totalKeywords} từ khóa (${m.longTailCount} Long-tail)`
                  : `Tổng hợp từ Top ${workspace.pages.length} trang đối thủ · ${m.totalKeywords} từ khóa (${m.longTailCount} Long-tail)`}
              </p>
            </div>
          </div>

          {/* 4 Core KPIs */}
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-[#e9f0ff] pt-4 sm:grid-cols-4">
            {/* KPI 1: Real Volume */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Tổng Volume (miễn phí)
              </span>
              {m.totalVolume !== null ? (
                <>
                  <div className="mt-1 text-2xl font-bold text-[#0f1b3d]">
                    {m.totalVolume.toLocaleString("vi-VN")}
                  </div>
                  <div className="mt-0.5 text-xs text-emerald-700">
                    {m.volumeKnownCount} từ có dữ liệu
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-lg font-bold text-[#5b6c93]">
                    Chưa có
                  </div>
                  <button
                    type="button"
                    disabled={enrichingVolume || m.totalKeywords === 0}
                    onClick={onEnrichVolume}
                    className="mt-0.5 w-fit text-left text-xs font-semibold text-[#1f6bff] hover:underline disabled:opacity-50"
                  >
                    {enrichingVolume ? "Đang lấy..." : "↻ Lấy Volume miễn phí"}
                  </button>
                </>
              )}
            </div>

            {/* KPI 2: SERP Difficulty */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Độ khó SERP
              </span>
              <div className="mt-1 text-2xl font-bold text-[#0f1b3d]">
                {m.serpDifficulty}
                <span className="text-sm font-normal text-[#5b6c93]">/100</span>
              </div>
              <span
                className={`mt-0.5 w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${diffBadge}`}
              >
                {m.serpDifficultyLabel}
              </span>
            </div>

            {/* KPI 3: Hupuna Content Gap */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Content Gap vs Hupuna
              </span>
              {m.domainContentOverview.coverage.total > 0 ? (
                <>
                  <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-semibold">
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                      Thiếu {m.domainContentOverview.coverage.missing}
                    </span>
                    {m.domainContentOverview.coverage.partial > 0 && (
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">
                        1 phần {m.domainContentOverview.coverage.partial}
                      </span>
                    )}
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                      Có {m.domainContentOverview.coverage.covered}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onGoTab("candidates")}
                    className="mt-1 w-fit text-left text-xs font-semibold text-[#1f6bff] hover:underline"
                  >
                    Lọc ở Từ khóa →
                  </button>
                </>
              ) : (
                <>
                  <div className="mt-1 text-2xl font-bold text-[#0f1b3d]">
                    {m.recommendedCount}
                    <span className="text-sm font-normal text-[#5b6c93]">
                      /{m.totalKeywords}
                    </span>
                  </div>
                  <span className="mt-0.5 text-xs text-[#53648c]">
                    Từ khóa Nên viết
                  </span>
                </>
              )}
            </div>

            {/* KPI 4: Intent Breakdown */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Phân bổ Intent
              </span>
              <IntentBreakdownBar items={m.intentBreakdown} />
            </div>
          </div>
        </div>

        {/* Compact 3-tile Competitor Content Benchmark Strip */}
        {workspace.pages.length > 0 && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#e9f0ff] pt-4 sm:grid-cols-3">
            <div className="rounded-xl border border-[#e6eefc] bg-[#f7faff] p-3">
              <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#53648c]">
                <span>Cơ cấu trang đối thủ</span>
                <button
                  type="button"
                  onClick={() => onGoTab("competitors")}
                  className="font-semibold text-[#1f6bff] hover:underline"
                >
                  Xem →
                </button>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1 text-xs font-semibold">
                {m.domainContentOverview.buckets.blog > 0 && (
                  <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">
                    Blog {m.domainContentOverview.buckets.blog}
                  </span>
                )}
                {m.domainContentOverview.buckets.product > 0 && (
                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                    SP {m.domainContentOverview.buckets.product}
                  </span>
                )}
                {m.domainContentOverview.buckets.category > 0 && (
                  <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                    DM {m.domainContentOverview.buckets.category}
                  </span>
                )}
                {m.domainContentOverview.buckets.other > 0 && (
                  <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">
                    Khác {m.domainContentOverview.buckets.other}
                  </span>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-[#e6eefc] bg-[#f7faff] p-3">
              <div className="text-xs font-medium text-[#53648c]">
                Mục tiêu độ dài &amp; heading
              </div>
              <div className="mt-1 text-sm font-bold text-[#0f1b3d]">
                {m.wordCountStats
                  ? `~${m.wordCountStats.recommended.toLocaleString("vi-VN")} từ`
                  : "Chưa đủ dữ liệu"}
                {m.domainContentOverview.avgHeadingsPerPage !== null && (
                  <span className="font-normal text-[#53648c]">
                    {" "}
                    · {m.domainContentOverview.avgHeadingsPerPage} H2–H3/trang
                  </span>
                )}
              </div>
              {m.wordCountStats && (
                <div className="mt-0.5 text-xs text-[#5b6c93]">
                  Trung vị đối thủ:{" "}
                  {m.wordCountStats.median.toLocaleString("vi-VN")} từ
                </div>
              )}
            </div>

            <div className="rounded-xl border border-[#e6eefc] bg-[#f7faff] p-3">
              <div className="text-xs font-medium text-[#53648c]">
                Độ mới nội dung (90 ngày)
              </div>
              <div className="mt-1 text-sm font-bold text-[#0f1b3d]">
                {m.domainContentOverview.lastmodKnownCount > 0 ? (
                  <>
                    {m.domainContentOverview.recent90DaysCount}
                    <span className="font-normal text-[#53648c]">
                      /{m.domainContentOverview.lastmodKnownCount} trang mới
                    </span>
                  </>
                ) : (
                  <span className="font-medium text-[#5b6c93]">
                    Chưa có thẻ lastmod
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-xs text-[#5b6c93]">
                {m.domainContentOverview.totalSitemapUrls > 0
                  ? `Đã đọc ${m.domainContentOverview.totalSitemapUrls.toLocaleString("vi-VN")} URL sitemap`
                  : `Từ ${workspace.pages.length} trang SERP`}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* RIGHT COLUMN (1/3): Compact Viability Score Gauge + Readiness + CTAs */}
      <aside className="flex flex-col justify-between rounded-2xl border border-[#dfe8fb] bg-white p-5 shadow-xs lg:col-span-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#0f1b3d]">
              Điểm cơ hội chủ đề
            </h3>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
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

          <div className="mt-4 rounded-xl border border-[#dce4ff] bg-[#f3f6ff] px-3.5 py-2.5 text-xs">
            <div className="font-semibold text-[#0f1b3d]">
              {workspace.candidateStats.approved} từ khóa đã duyệt ·{" "}
              {semanticSelectedCount} LSI/Semantic
            </div>
            <div className="mt-0.5 text-[#43547d]">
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
            className="w-full rounded-xl border border-[#b9d0ff] bg-[#f4f6ff] px-4 py-2 text-xs font-semibold text-[#1f6bff] hover:bg-[#e8ecff]"
          >
            {workspace.referenceOutline
              ? "Xem & chỉnh Dàn ý tham khảo"
              : "Lập Dàn ý tham khảo"}
          </button>
          <button
            type="button"
            onClick={onSendToWriting}
            className="w-full rounded-xl bg-[#0f1b3d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#243252]"
          >
            Chuyển sang Viết bài ngay →
          </button>
        </div>
      </aside>
    </div>
  );
}

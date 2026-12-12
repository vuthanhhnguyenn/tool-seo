"use client";

import type { CompetitorWorkspace, KeywordCandidateDto } from "@seo/shared";
import { useMemo } from "react";
import {
  IntentBreakdownBar,
  ScoreGauge,
  SummaryChecklist,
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
      {/* LEFT COLUMN (2/3): Topic Header + 4 KPIs + Landscape Chart */}
      <div className="flex flex-col gap-4 lg:col-span-8">
        {/* Executive Topic Card */}
        <section className="rounded-xl border border-[#dfe8fb] bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0f1b3d] text-white">
                <svg
                  viewBox="0 0 24 24"
                  width="20"
                  height="20"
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
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold text-[#0f1b3d]">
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
                    ? `Tổng hợp từ ${workspace.domains?.length ?? 0} website đối thủ · ${workspace.pages.length} trang & trang con từ Sitemap (${workspace.pages.filter((p) => p.fetchedAt && !p.crawlError).length} trang đã crawl sâu)`
                    : `Bức tranh nhu cầu tìm kiếm & độ cạnh tranh tổng hợp từ Top ${workspace.pages.length} trang đối thủ Google Việt Nam`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onGoTab("candidates")}
                className="rounded-full border border-[#bcd3ff] bg-[#eaf1ff] px-3 py-1 text-xs font-semibold text-[#1f6bff] hover:bg-[#d6e3ff]"
              >
                {m.totalKeywords} Từ khóa
              </button>
              <button
                type="button"
                onClick={() => onGoTab("candidates")}
                className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
              >
                ⚡ {m.quickWinsCount} Quick Wins
              </button>
            </div>
          </div>

          {/* 4 KPI Strip (AIKTP style) */}
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-[#e9f0ff] pt-4 sm:grid-cols-4">
            {/* KPI 1: Real Volume (Free KeywordTool / Keyword Planner / DataForSEO) */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Tổng Volume (miễn phí)
              </span>
              {m.totalVolume !== null ? (
                <>
                  <div className="mt-1.5 text-2xl font-bold text-[#0f1b3d]">
                    {m.totalVolume.toLocaleString("vi-VN")}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 text-xs text-emerald-700">
                    <span>{m.volumeKnownCount} từ có dữ liệu</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1.5 text-lg font-bold text-[#5b6c93]">
                    Chưa có
                  </div>
                  <button
                    type="button"
                    disabled={enrichingVolume || m.totalKeywords === 0}
                    onClick={onEnrichVolume}
                    className="mt-1 w-fit text-left text-xs font-semibold text-[#3b8cff] hover:underline disabled:opacity-50"
                  >
                    {enrichingVolume
                      ? "Đang lấy Volume..."
                      : "↻ Lấy Volume miễn phí"}
                  </button>
                </>
              )}
            </div>

            {/* KPI 2: SERP Difficulty */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Độ khó SERP
              </span>
              <div className="mt-1.5 text-2xl font-bold text-[#0f1b3d]">
                {m.serpDifficulty}
                <span className="text-sm font-normal text-[#5b6c93]">/100</span>
              </div>
              <span
                className={`mt-1 w-fit rounded-full px-2 py-0.5 text-xs font-semibold ${diffBadge}`}
              >
                {m.serpDifficultyLabel}
              </span>
            </div>

            {/* KPI 3: Recommended / Long-tail */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Từ khóa Nên viết
              </span>
              <div className="mt-1.5 text-2xl font-bold text-[#0f1b3d]">
                {m.recommendedCount}
                <span className="text-sm font-normal text-[#5b6c93]">
                  /{m.totalKeywords}
                </span>
              </div>
              <span className="mt-1 text-xs text-[#53648c]">
                {m.longTailCount} từ Long-tail
              </span>
            </div>

            {/* KPI 4: Intent Breakdown Multi-color Bar */}
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-[#5b6c93]">
                Phân bổ Intent
              </span>
              <IntentBreakdownBar items={m.intentBreakdown} />
            </div>
          </div>

          {/* Free Domain Content Overview (100% real data from sitemap + crawled pages + Hupuna catalog) */}
          {workspace.pages.length > 0 && (
            <div className="mt-4 grid grid-cols-2 gap-3 border-t border-[#eef0f6] pt-4 sm:grid-cols-4">
              <div className="rounded-lg border border-[#edf0f7] bg-[#fafbfe] p-3">
                <div className="text-[11px] font-medium text-[#737687]">
                  Cơ cấu trang đối thủ
                </div>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] font-semibold text-[#1f2230]">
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
                {m.domainContentOverview.totalSitemapUrls > 0 && (
                  <div className="mt-1 text-[10px] text-[#737687]">
                    Đã quét{" "}
                    {m.domainContentOverview.totalSitemapUrls.toLocaleString(
                      "vi-VN",
                    )}{" "}
                    URL sitemap
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-[#edf0f7] bg-[#fafbfe] p-3">
                <div className="text-[11px] font-medium text-[#737687]">
                  Độ mới nội dung (90 ngày)
                </div>
                <div className="mt-1 text-base font-bold text-[#1f2230]">
                  {m.domainContentOverview.lastmodKnownCount > 0 ? (
                    <>
                      {m.domainContentOverview.recent90DaysCount}
                      <span className="text-xs font-normal text-[#737687]">
                        /{m.domainContentOverview.lastmodKnownCount} trang
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-[#737687]">
                      Chưa có lastmod
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-[#737687]">
                  Đọc từ thẻ lastmod sitemap
                </div>
              </div>

              <div className="rounded-lg border border-[#edf0f7] bg-[#fafbfe] p-3">
                <div className="text-[11px] font-medium text-[#737687]">
                  Độ sâu H2/H3 trung bình
                </div>
                <div className="mt-1 text-base font-bold text-[#1f2230]">
                  {m.domainContentOverview.avgHeadingsPerPage !== null ? (
                    <>
                      {m.domainContentOverview.avgHeadingsPerPage}{" "}
                      <span className="text-xs font-normal text-[#737687]">
                        mục/trang
                      </span>
                    </>
                  ) : (
                    <span className="text-xs font-medium text-[#737687]">
                      Chưa crawl
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[10px] text-[#737687]">
                  Trên {m.domainContentOverview.crawledPages} trang đã crawl sâu
                </div>
              </div>

              <div className="rounded-lg border border-[#edf0f7] bg-[#fafbfe] p-3">
                <div className="text-[11px] font-medium text-[#737687]">
                  Content Gap vs Hupuna
                </div>
                {m.domainContentOverview.coverage.total > 0 ? (
                  <>
                    <div className="mt-1 flex flex-wrap gap-1 text-[11px] font-semibold">
                      <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700">
                        Thiếu {m.domainContentOverview.coverage.missing}
                      </span>
                      {m.domainContentOverview.coverage.partial > 0 && (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-sky-700">
                          1 phần {m.domainContentOverview.coverage.partial}
                        </span>
                      )}
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">
                        Đã có {m.domainContentOverview.coverage.covered}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onGoTab("candidates")}
                      className="mt-1 text-[10px] font-semibold text-[#5264ed] hover:underline"
                    >
                      Lọc chi tiết ở Từ khóa →
                    </button>
                  </>
                ) : (
                  <div className="mt-1 text-xs font-medium text-[#737687]">
                    Chưa có dữ liệu đối chiếu
                  </div>
                )}
              </div>
            </div>
          )}
        </section>

        {/* Competitor Landscape & Content Benchmark Card */}
        <section className="rounded-xl border border-[#dfe8fb] bg-white p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#0f1b3d]">
                Cấu trúc đối thủ Top SERP &amp; Mục tiêu nội dung
              </h3>
              <p className="text-xs text-[#5b6c93]">
                Phân tích loại trang đang chiếm top và độ dài bài viết thực tế từ{" "}
                {workspace.pages.length} trang đối thủ
              </p>
            </div>
            <button
              type="button"
              onClick={() => onGoTab("competitors")}
              className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs font-medium text-[#243459] hover:bg-[#f1f6ff]"
            >
              Xem &amp; lọc trang đối thủ
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-12">
            {/* Horizontal bar chart of competitor page kinds */}
            <div className="flex flex-col gap-2.5 md:col-span-7">
              {m.pageDistribution.length === 0 ? (
                <p className="py-6 text-center text-xs text-[#5b6c93]">
                  Chưa có dữ liệu phân loại trang đối thủ.
                </p>
              ) : (
                m.pageDistribution.slice(0, 5).map((item) => (
                  <div key={item.kind} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-[#1a2850]">
                        {item.label}
                      </span>
                      <span className="text-[#53648c]">
                        {item.count} trang ({item.pct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#e9f0ff]">
                      <div
                        className="h-full rounded-full bg-[#4a8dff]"
                        style={{ width: `${Math.max(item.pct, 4)}%` }}
                      />
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* 2 Insight stat tiles (mirroring AIKTP right-side trend cards) */}
            <div className="flex flex-col gap-2.5 md:col-span-5">
              <div className="rounded-xl border border-[#e8ebf3] bg-[#f8f9fc] p-3.5">
                <div className="text-xs font-medium text-[#53648c]">
                  Độ dài bài viết khuyến nghị
                </div>
                {m.wordCountStats ? (
                  <>
                    <div className="mt-1 text-lg font-bold text-emerald-700">
                      ~{m.wordCountStats.recommended.toLocaleString("vi-VN")} từ
                    </div>
                    <div className="mt-0.5 text-xs text-[#5b6c93]">
                      Trung vị đối thủ:{" "}
                      {m.wordCountStats.median.toLocaleString("vi-VN")} từ (
                      {m.wordCountStats.min.toLocaleString("vi-VN")}–
                      {m.wordCountStats.max.toLocaleString("vi-VN")})
                    </div>
                  </>
                ) : (
                  <div className="mt-1 text-sm font-semibold text-[#5b6c93]">
                    Chưa đủ dữ liệu crawl
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-[#dce4ff] bg-[#f3f6ff] p-3.5">
                <div className="text-xs font-medium text-[#3b4ca8]">
                  Sẵn sàng cho bước Viết bài
                </div>
                <div className="mt-1 text-sm font-bold text-[#0f1b3d]">
                  {workspace.candidateStats.approved} từ khóa đã duyệt ·{" "}
                  {semanticSelectedCount} LSI/Semantic
                </div>
                <div className="mt-0.5 text-xs text-[#43547d]">
                  {workspace.referenceOutline
                    ? "Đã có dàn ý tham khảo sẵn sàng chuyển sang Viết bài"
                    : "Chạy Đánh giá đa AI để tự tổng hợp 3 phương án dàn ý"}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* RIGHT COLUMN (1/3): Cluster Viability Score Gauge + Checklist + CTAs */}
      <aside className="flex flex-col justify-between rounded-xl border border-[#dfe8fb] bg-white p-5 shadow-xs lg:col-span-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-[#0f1b3d]">
              Điểm cơ hội chủ đề
            </h3>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-800">
              Tổng hợp SERP
            </span>
          </div>

          <div className="mt-4">
            <ScoreGauge score={m.viabilityScore} tone={m.viabilityTone} />
            <div className="mt-3 flex justify-center">
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${toneBadge}`}
              >
                {m.viabilityLabel}
              </span>
            </div>
          </div>

          <SummaryChecklist items={m.checklist} />
        </div>

        <div className="mt-6 flex flex-col gap-2">
          <button
            type="button"
            onClick={() => onGoTab("outline")}
            className="w-full rounded-xl border border-[#b9d0ff] bg-[#f4f6ff] px-4 py-2.5 text-xs font-semibold text-[#3f50c8] hover:bg-[#e8ecff]"
          >
            {workspace.referenceOutline
              ? "Xem & chỉnh Dàn ý tham khảo"
              : "Lập Dàn ý tham khảo cho chủ đề"}
          </button>
          <button
            type="button"
            onClick={onSendToWriting}
            className="w-full rounded-xl bg-[#0f1b3d] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#243252]"
          >
            Chuyển sang Viết bài ngay →
          </button>
        </div>
      </aside>
    </div>
  );
}

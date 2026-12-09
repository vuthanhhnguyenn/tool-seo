"use client";

import type { RunDetailDto } from "@seo/shared";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { competitorLink, startFromCluster } from "@/lib/competitor-handoff";
import {
  IntentBreakdownBar,
  ScoreGauge,
  SummaryChecklist,
} from "../../../_components/topic-summary-ui";
import { computeResearchMetrics } from "../_utils/research-metrics";
import type { View } from "../_utils/workspace";

export function ResearchOverviewPanel({
  detail,
  view,
  onShow,
  onDownloadCsv,
}: {
  detail: RunDetailDto;
  view: View;
  onShow: (v: View) => void;
  onDownloadCsv: () => void;
}) {
  const router = useRouter();
  const [startingComp, setStartingComp] = useState(false);
  const [compError, setCompError] = useState<string | null>(null);

  const m = useMemo(
    () => computeResearchMetrics(detail, view),
    [detail, view],
  );

  const targetClusterId =
    m.activeClusterId ?? m.topClusters[0]?.id ?? detail.clusters[0]?.id ?? null;

  const toneBadge =
    m.viabilityTone === "high"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : m.viabilityTone === "moderate"
        ? "bg-amber-50 text-amber-800 border-amber-200"
        : "bg-red-50 text-red-800 border-red-200";

  async function handleSendClusterToCompetitors() {
    if (!targetClusterId) return;
    setStartingComp(true);
    setCompError(null);
    try {
      const started = await startFromCluster(targetClusterId);
      router.push(competitorLink(started.runId, started.jobId));
    } catch (cause) {
      setCompError(errorMessage(cause));
    } finally {
      setStartingComp(false);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* LEFT COLUMN (2/3): Topic Cluster Header + 4 KPIs + Top Clusters Bar Chart */}
      <div className="flex flex-col gap-4 lg:col-span-8">
        <section className="rounded-xl border border-line bg-surface p-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#182238] text-white">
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
                    d="M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-xl font-bold text-[#1f2230]">
                    {m.scopeTitle}
                  </h2>
                  <span className="rounded-full bg-[#182238] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                    {m.scopeBadge}
                  </span>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  Tổng quan nhu cầu tìm kiếm &amp; phân cụm từ khóa Google Việt
                  Nam
                  {m.activeClusterId !== null && (
                    <>
                      {" "}
                      ·{" "}
                      <button
                        type="button"
                        onClick={() => onShow("all")}
                        className="font-medium text-accent hover:underline"
                      >
                        Xem toàn lượt
                      </button>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-[#d5dcff] bg-[#eef1ff] px-3 py-1 text-xs font-semibold text-[#4556d6]">
                {m.totalKeywords} Từ khóa
              </span>
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
                ⚡ {m.quickWinsCount} Quick Wins
              </span>
            </div>
          </div>

          {/* 4 KPI Strip (AIKTP style) */}
          <div className="mt-5 grid grid-cols-2 gap-4 border-t border-line/70 pt-4 sm:grid-cols-4">
            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Tổng Volume
              </span>
              <div className="mt-1.5 text-2xl font-bold text-text">
                {m.totalVolume !== null
                  ? m.totalVolume.toLocaleString("vi-VN")
                  : "Chưa có"}
              </div>
              <span className="mt-1 text-[11px] text-emerald-700">
                {m.volumeKnownCount}/{m.totalKeywords} từ có số liệu
              </span>
            </div>

            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Số cụm (Clusters)
              </span>
              <div className="mt-1.5 text-2xl font-bold text-text">
                {m.clusterCount}
              </div>
              <span className="mt-1 text-[11px] text-muted">
                {m.keptKeywords} từ đã giữ
              </span>
            </div>

            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Từ khóa Long-tail
              </span>
              <div className="mt-1.5 text-2xl font-bold text-text">
                {m.longTailCount}
                <span className="text-sm font-normal text-muted">
                  /{m.totalKeywords}
                </span>
              </div>
              <span className="mt-1 text-[11px] text-muted">
                {m.reviewCount > 0
                  ? `${m.reviewCount} từ cần xem`
                  : "Đã phân loại sạch"}
              </span>
            </div>

            <div className="flex flex-col justify-between">
              <span className="text-xs font-medium text-muted">
                Phân bổ Intent
              </span>
              <IntentBreakdownBar items={m.intentBreakdown} />
            </div>
          </div>
        </section>

        {/* Top Topic Clusters Bar Chart */}
        {m.topClusters.length > 0 && (
          <section className="rounded-xl border border-line bg-surface p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-text">
                  Top cụm từ khóa nổi bật (Topic Clusters)
                </h3>
                <p className="text-xs text-muted">
                  Bấm trực tiếp vào từng cụm để lọc bảng từ khóa và xem điểm
                  tiềm năng riêng
                </p>
              </div>
              <button
                type="button"
                onClick={onDownloadCsv}
                className="rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-medium text-text hover:bg-raised"
              >
                Xuất CSV
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-2.5">
              {m.topClusters.map((c) => {
                const isSelected = m.activeClusterId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onShow(c.id)}
                    className={`flex flex-col gap-1 rounded-lg border px-3 py-2 text-left transition ${
                      isSelected
                        ? "border-[#5b70f5] bg-[#f4f6ff]"
                        : "border-transparent hover:bg-raised"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-semibold text-text">
                        {c.name}
                      </span>
                      <span className="shrink-0 text-muted">
                        {c.keywordCount} từ
                        {c.volume > 0
                          ? ` · ${c.volume.toLocaleString("vi-VN")}/tháng`
                          : ""}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#eef0f6]">
                      <div
                        className="h-full rounded-full bg-[#5b70f5]"
                        style={{ width: `${c.pct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {/* RIGHT COLUMN (1/3): Viability Gauge + 4 Checklist Items + CTAs */}
      <aside className="flex flex-col justify-between rounded-xl border border-line bg-surface p-5 shadow-xs lg:col-span-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-bold text-text">
              Điểm tiềm năng cụm
            </h3>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-800">
              Tổng hợp cụm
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
          {compError && (
            <p className="text-xs text-danger" role="alert">
              {compError}
            </p>
          )}
          {m.reviewCount > 0 && (
            <button
              type="button"
              onClick={() => onShow("review")}
              className="w-full rounded-xl border border-[#cfd5fb] bg-[#f4f6ff] px-4 py-2.5 text-xs font-semibold text-[#3f50c8] hover:bg-[#e8ecff]"
            >
              Rà soát {m.reviewCount} từ cần duyệt
            </button>
          )}
          <button
            type="button"
            disabled={startingComp || !targetClusterId}
            onClick={() => void handleSendClusterToCompetitors()}
            className="w-full rounded-xl bg-[#182238] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#243252] disabled:opacity-50"
          >
            {startingComp
              ? "Đang tạo lượt đối thủ..."
              : m.activeClusterId
                ? "Nghiên cứu đối thủ cho cụm này →"
                : "Nghiên cứu đối thủ cho cụm top 1 →"}
          </button>
        </div>
      </aside>
    </div>
  );
}

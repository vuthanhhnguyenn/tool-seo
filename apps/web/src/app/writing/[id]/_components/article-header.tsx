"use client"; // header card: back link, status line, step bar and the "more actions" menu

import type { ArticleDetail } from "@seo/shared";
import Link from "next/link";
import { button } from "../../../_components/ui";
import { INTENT_SHORT } from "../../../research/_components/labels";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { openBlocking } from "../_utils/draft-stream";
import { articleSteps, draftStats, WRITING_STEPS, type Tab, type WriteProgress } from "../_utils/steps";

/** Where the open step puts its buttons (the article tab portals into this element). */
export const ACTION_SLOT = "article-bar-actions";

type Props = {
  detail: ArticleDetail;
  tab: Tab;
  notice: string;
  /** Set while the AI writes the whole article. */
  progress: WriteProgress | null;
  openStep: (index: number) => void;
  openHistory: () => void;
};

export function ArticleHeader({ detail, tab, notice, progress, openStep, openHistory }: Props) {
  const blockers = openBlocking(detail.draftReport, detail.skips).length;
  const stats = draftStats(detail.draft);
  const steps = articleSteps({
    tab,
    hasDraft: detail.draft !== null,
    outlineApproved: detail.status !== "new" && detail.status !== "outline_review",
    blockers,
    approved: detail.approvedVersionId !== null,
  });

  return (
    <section className="card sticky top-0 z-20 flex flex-col gap-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
          <p className="flex min-w-0 items-baseline gap-2">
            <Link href="/writing" className="link shrink-0">
              ← Danh sách bài
            </Link>
            <span className="truncate text-base font-semibold" title={detail.focusKeyword}>
              {detail.focusKeyword}
            </span>
          </p>
          <p role="status" className="truncate text-sm text-muted" title={stats ? `${stats.words} từ · ${stats.sections} mục · ${stats.faq} FAQ` : undefined}>
            <StatusBadge {...statusInfo("article", detail.status)} />
            {stats && ` · ${stats.words.toLocaleString("vi-VN")} từ · ${stats.sections} mục · ${stats.faq} FAQ`}
            {detail.intents.length > 1 && ` · ${detail.intents.map((i) => INTENT_SHORT[i]).join(" + ")} (${detail.intentLayout === "mixed" ? "trộn đều" : "chia khối"})`}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
        <div id={ACTION_SLOT} className="flex items-center gap-2" />
        <details className="menu">
          <summary className={`${button} whitespace-nowrap`}><span className="hidden xl:inline">Thao tác </span>khác ▾</summary>
          <div>
            <button
              type="button"
              onClick={(e) => {
                e.currentTarget.closest("details")?.removeAttribute("open");
                openHistory();
              }}
            >
              <span className="font-medium">Lịch sử bản</span>
              <span className="text-muted">Xem và quay về bản cũ, kể cả bản trước khi AI biên tập</span>
            </button>
          </div>
        </details>
        </div>
      </div>
      <ol className="steps" aria-label="Các bước viết bài">
        {steps.map((step, i) => (
          <li key={WRITING_STEPS[i]} data-state={step.state} aria-current={step.state === "active" ? "step" : undefined}>
            <button
              type="button"
              disabled={!step.enabled}
              className="inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
              onClick={() => openStep(i)}
            >
              <span>{step.state === "done" ? "✓" : i + 1}</span>
              {WRITING_STEPS[i]}
            </button>
          </li>
        ))}
      </ol>
      {draftNeedsAttention(detail, blockers, openStep)}
      {progress && (
        <div className="flex flex-col gap-1">
          <p className="flex justify-between gap-3 text-sm">
            <span>
              <span className="spinner" aria-hidden="true" />
              <StatusBadge tone="wait" running label={progress.label} />
            </span>
            <span className="font-semibold tabular-nums">{progress.percent}%</span>
          </p>
          <div className="progress" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label={progress.label}>
            <div className="progress-fill progress-busy" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="hint">
          {notice}
        </p>
      )}
    </section>
  );
}

/** A reminder like "3 lỗi chặn cần xử lý · Xem ngay" so the user never has to guess what is left. */
function draftNeedsAttention(detail: ArticleDetail, blockers: number, openStep: (index: number) => void) {
  if (!detail.draft || detail.approvedVersionId !== null || blockers === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-3 text-sm">
      <StatusBadge tone="error" label={`${blockers} lỗi chặn cần xử lý`} />
      <button type="button" className="link" onClick={() => openStep(2)}>
        Xem ngay
      </button>
    </p>
  );
}

"use client"; // header card: back link, status line, step bar and the "more actions" menu

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { button, field, Problem, Spinner } from "../../../_components/ui";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { ARTICLE_TYPES, ArticleDetailSchema, type ArticleDetail, type PageType } from "../../_utils/article-contract";
import { ResearchModeField } from "../../_components/research-mode-field";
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
  patch: (part: Partial<ArticleDetail>) => void;
};

export function ArticleHeader({ detail, tab, notice, progress, openStep, openHistory, patch }: Props) {
  const blockers = openBlocking(detail.draftReport, detail.skips).length;
  const stats = draftStats(detail.draft);
  const steps = articleSteps({
    tab,
    hasDraft: detail.draft !== null,
    outlineApproved: detail.status !== "new" && detail.status !== "outline_review",
    blockers,
    approved: detail.approvedVersionId !== null,
  });

  const box = useRef<HTMLElement>(null);
  // Sticky parts below the header (section list) read this to sit under it, whatever its height is.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const publish = () => document.documentElement.style.setProperty("--article-header-h", `${el.offsetHeight}px`);
    publish();
    const watcher = new ResizeObserver(publish);
    watcher.observe(el);
    return () => {
      watcher.disconnect();
      document.documentElement.style.removeProperty("--article-header-h");
    };
  }, []);

  return (
    <section ref={box} className="article-header card flex flex-col gap-3 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
          <div className="flex min-w-0 items-baseline gap-2">
            <Link href="/writing" className="link shrink-0">
              ← Danh sách bài
            </Link>
            <h1 className="truncate text-base font-semibold" title={detail.focusKeyword}>
              {detail.focusKeyword}
            </h1>
          </div>
          <p role="status" className="truncate text-sm text-muted" title={stats ? `${stats.words} từ · ${stats.sections} mục · ${stats.faq} FAQ` : undefined}>
            <StatusBadge {...statusInfo("article", detail.status)} />
            {stats && ` · ${stats.words.toLocaleString("vi-VN")} từ · ${stats.sections} mục · ${stats.faq} FAQ`}
            {detail.intents.length > 1 && ` · ${detail.intents.map((i) => INTENT_SHORT[i]).join(" + ")} (${detail.intentLayout === "mixed" ? "trộn đều" : "chia khối"})`}
          </p>
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-2">
        <div id={ACTION_SLOT} className="flex min-w-0 max-w-full flex-wrap items-center gap-2" />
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
      <ArticleTypeSummary detail={detail} patch={patch} />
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

/** One line in the sticky header; the controls open as a floating panel so the header never grows. */
function ArticleTypeSummary({ detail, patch }: { detail: ArticleDetail; patch: (part: Partial<ArticleDetail>) => void }) {
  const [open, setOpen] = useState(false);
  const label = ARTICLE_TYPES.find((t) => t.value === detail.pageType)?.label ?? String(detail.pageType);
  useEffect(() => {
    if (!open) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [open]);
  return (
    <div className="relative flex flex-wrap items-center gap-2 border-t border-line pt-2 text-sm">
      <span className="text-muted">Kiểu bài:</span>
      <span className="font-medium">{label}</span>
      {detail.researchMode && <span className="badge badge-accent">Tự tìm tài liệu</span>}
      <button type="button" className="btn btn-sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        {open ? "Đóng" : "Đổi"}
      </button>
      {open && (
        <div role="dialog" aria-label="Đổi kiểu bài" className="type-popover card">
          <ArticleTypeControls detail={detail} patch={patch} />
        </div>
      )}
    </div>
  );
}

function ArticleTypeControls({ detail, patch }: { detail: ArticleDetail; patch: (part: Partial<ArticleDetail>) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ pageType: PageType; researchMode: boolean; sourceUrl?: string | null } | null>(null);

  async function save(next: { pageType: PageType; researchMode: boolean; sourceUrl?: string | null }) {
    setSaving(true); setError(null); setPending(next);
    try {
      const updated = await callBe(ArticleDetailSchema, `writing/articles/${detail.id}/type`, jsonBody("PUT", next));
      patch(updated);
      setPending(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setSaving(false); }
  }

  const pageType = pending?.pageType ?? detail.pageType as PageType;
  const researchMode = pending?.researchMode ?? Boolean(detail.researchMode);
  const savedUrl = pending?.sourceUrl ?? detail.sourceUrl ?? "";
  const [draftUrl, setDraftUrl] = useState(savedUrl);
  const sourceUrl = savedUrl;
  return (
    <div className="grid gap-2">
      <fieldset disabled={saving}>
        <legend className="mb-2 text-sm font-medium">Kiểu bài</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {ARTICLE_TYPES.map(({ value, label }) => (
            <label key={value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border p-3 has-checked:border-accent has-checked:bg-raised">
              <input type="radio" name="article-page-type" value={value} checked={pageType === value} onChange={() => void save({ pageType: value, researchMode, sourceUrl: value === "rewrite" ? sourceUrl : null })} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {pageType === "rewrite" && <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Link bài cần viết lại</span>
        <input
          type="url"
          className={field}
          value={draftUrl}
          onChange={(e) => setDraftUrl(e.target.value)}
          onBlur={() => draftUrl.trim() !== sourceUrl && void save({ pageType, researchMode, sourceUrl: draftUrl.trim() })}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        />
        {sourceUrl && <a href={sourceUrl} target="_blank" rel="noreferrer" className="link truncate">Mở bài cũ</a>}
      </label>}
      <ResearchModeField checked={researchMode} onChange={(checked) => void save({ pageType, researchMode: checked })} />
      {saving && <span className="text-xs text-muted"><Spinner /> Đang lưu…</span>}
      {detail.outline && <p className="hint">Tạo lại dàn ý để áp dụng</p>}
      {error && <Problem message={error} retry={() => pending && void save(pending)} />}
    </div>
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

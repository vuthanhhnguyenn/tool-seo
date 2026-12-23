"use client"; // sticky article actions and workflow navigation

import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { field, Problem, Spinner } from "../../../_components/ui";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { isHttpUrl, ARTICLE_TYPES, ArticleDetailSchema, type ArticleDetail, type PageType } from "../../_utils/article-contract";
import { ResearchModeField } from "../../_components/research-mode-field";
import { INTENT_SHORT } from "../../../research/_components/labels";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { flushPendingAutosaves } from "../_utils/use-autosave";
import { openBlocking } from "../_utils/draft-stream";
import { articleSteps, draftStats, WRITING_STEPS, type Tab, type WriteProgress } from "../_utils/steps";

/** Portal targets for draft tools and the live save indicator. */
export const ACTION_SLOT = "article-bar-actions";
export const SAVE_SLOT = "article-bar-save";

type Props = {
  detail: ArticleDetail;
  comparison?: ReactNode;
  mockDraft?: boolean;
  tab: Tab;
  notice: string;
  /** Set while the AI writes the whole article. */
  progress: WriteProgress | null;
  openStep: (index: number) => void;
  openHistory: () => void;
  patch: (part: Partial<ArticleDetail>) => void;
  backHref?: string;
  backLabel?: string;
};

export function ArticleHeader({ detail, comparison, mockDraft, tab, notice, progress, openStep, openHistory, patch, backHref = "/writing", backLabel = "Về danh sách bài viết" }: Props) {
  const blockers = openBlocking(detail.draftReport, detail.skips).length;
  const stats = draftStats(detail.draft);
  const steps = articleSteps({
    tab,
    hasDraft: detail.draft !== null,
    outlineApproved: detail.status !== "new" && detail.status !== "outline_review",
    blockers,
    approved: detail.approvedVersionId !== null,
  });

  const title =
    detail.draft?.draft.h1?.trim() ||
    detail.draft?.draft.title.trim() ||
    (detail.outline ? detail.outline.outline.titles[detail.outline.chosenTitle]?.trim() : "") ||
    detail.focusKeyword;
  const tools = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);

  function closeTools(restoreFocus = false) {
    if (tools.current) tools.current.open = false;
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <header className="reading-topbar">
        <div className="reading-bar-inner">
          <Link href={backHref} aria-label={backLabel} title={backLabel} className="reading-back">←</Link>
          {backHref.startsWith("/pipeline/") && (
            <Link href={backHref} className="btn btn-sm whitespace-nowrap shrink-0">
              Quy trình SEO
            </Link>
          )}
          <h1 className="reading-title" title={title}>{title}</h1>
          {(mockDraft || detail.mode === "mock" || detail.draft?.generationMode === "mock") && (
            <span className="badge badge-warn shrink-0" title="Bản nháp dùng dữ liệu giả">Giả lập</span>
          )}
          <div id={SAVE_SLOT} className="reading-save-slot" hidden={tab !== "draft"} />
          {detail.draft && tab !== "export" && (
            <button type="button" onClick={() => openStep(3)} className="btn btn-sm btn-primary whitespace-nowrap">
              <span>Duyệt<span className="reading-export-label"> và xuất</span></span>
            </button>
          )}
          <details
            ref={tools}
            className="reading-tools"
            onBlur={(event) => {
              const next = event.relatedTarget;
              // The list of AI models floats outside this panel but belongs to it.
              if (next && !event.currentTarget.contains(next) && !next.closest("[data-model-layer]")) closeTools();
            }}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || event.defaultPrevented || !event.currentTarget.open) return;
              event.preventDefault();
              closeTools(true);
            }}
          >
            <summary ref={trigger} className="btn btn-sm" aria-label="Công cụ bài viết">
              <span aria-hidden="true">⋯</span>
            </summary>
            <div className="reading-tools-panel">
              <div className="reading-article-info">
                <p className="font-semibold">{title}</p>
                <p>Từ khóa chính: {detail.focusKeyword}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge {...statusInfo("article", detail.status)} />
                  {stats && <span>{stats.words.toLocaleString("vi-VN")} từ · {stats.sections} mục · {stats.faq} FAQ</span>}
                  <span>{detail.intents.map((i) => INTENT_SHORT[i]).join(" + ")} {detail.intents.length > 1 && (detail.intentLayout === "mixed" ? "(trộn đều)" : "(chia khối)")}</span>
                </div>
              </div>
              <div className="reading-tool-actions">
                <button type="button" className="btn btn-sm" onClick={() => { closeTools(true); openHistory(); }}>Lịch sử phiên bản</button>
                {detail.draft && (
                  <button type="button" className="btn btn-sm" onClick={() => { closeTools(true); openStep(2); }}>
                    {blockers ? `Kiểm tra · ${blockers} lỗi chặn` : "Kiểm tra SEO"}
                  </button>
                )}
                {detail.sourceUrl && isHttpUrl(detail.sourceUrl) && (
                  <a className="btn btn-sm" href={detail.sourceUrl} target="_blank" rel="noreferrer">Mở bài nguồn</a>
                )}
              </div>
              <div id={ACTION_SLOT} className="reading-draft-actions" hidden={tab !== "draft"} />
              <details className="reading-settings">
                <summary className="cursor-pointer font-medium">Thiết lập bài viết</summary>
                <ArticleTypeSummary detail={detail} patch={patch} />
              </details>
            </div>
          </details>
        </div>
        {comparison && <div className="border-t border-line px-3 py-2">{comparison}</div>}
      </header>
      <section className="reading-workflow">
        <ol className="steps" aria-label="Các bước viết bài">
          {steps.map((step, i) => (
            <li key={WRITING_STEPS[i]} data-state={step.state} aria-current={step.state === "active" ? "step" : undefined}>
              <button
                type="button"
                disabled={!step.enabled}
                data-review-trigger={i === 2 ? "" : undefined}
                className="inline-flex items-center gap-2 disabled:cursor-not-allowed disabled:opacity-50"
                onClick={() => openStep(i)}
              >
                <span>{step.state === "done" ? "✓" : i + 1}</span>
                {WRITING_STEPS[i]}
              </button>
            </li>
          ))}
        </ol>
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
    </>
  );
}

function ArticleTypeSummary({ detail, patch }: { detail: ArticleDetail; patch: (part: Partial<ArticleDetail>) => void }) {
  const label = ARTICLE_TYPES.find((t) => t.value === detail.pageType)?.label ?? String(detail.pageType);
  return (
    <div className="mt-3 grid min-w-0 gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-muted">Kiểu bài:</span>
        <span className="font-medium">{label}</span>
        {detail.researchMode && <span className="badge badge-accent">Tự tìm tài liệu</span>}
      </div>
      <ArticleTypeControls detail={detail} patch={patch} />
    </div>
  );
}

function ArticleTypeControls({ detail, patch }: { detail: ArticleDetail; patch: (part: Partial<ArticleDetail>) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<{ pageType: PageType; researchMode: boolean; sourceUrl?: string | null } | null>(null);

  async function save(next: { pageType: PageType; researchMode: boolean; sourceUrl?: string | null }) {
    if (next.pageType === "rewrite" && !isHttpUrl(next.sourceUrl ?? "")) {
      setError("Nhập đường dẫn hợp lệ của bài cũ.");
      return;
    }
    setSaving(true); setError(null); setPending(next);
    try {
      if (!(await flushPendingAutosaves())) throw new Error("Hãy lưu lại nội dung trước khi đổi thiết lập.");
      const updated = await callBe(ArticleDetailSchema, `writing/articles/${detail.id}/type`, jsonBody("PUT", next));
      patch({ pageType: updated.pageType, researchMode: updated.researchMode, sourceUrl: updated.sourceUrl, source: updated.source });
      setPending(null);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally { setSaving(false); }
  }

  const pageType = pending?.pageType ?? detail.pageType as PageType;
  const researchMode = pending?.researchMode ?? Boolean(detail.researchMode);
  const savedUrl = pending?.sourceUrl ?? detail.sourceUrl ?? "";
  const [draftUrl, setDraftUrl] = useState(savedUrl);
  const sourceUrl = draftUrl.trim();
  const stage = (next: NonNullable<typeof pending>) => { setPending(next); setError(null); };
  return (
    <div className="grid gap-2">
      <fieldset disabled={saving}>
        <legend className="mb-2 text-sm font-medium">Kiểu bài</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {ARTICLE_TYPES.map(({ value, label }) => (
            <label key={value} className="flex min-h-10 cursor-pointer items-center gap-3 rounded-lg border p-3 has-checked:border-accent has-checked:bg-raised">
              <input type="radio" name="article-page-type" value={value} checked={pageType === value} onChange={() => stage({ pageType: value, researchMode, sourceUrl: value === "rewrite" ? sourceUrl : null })} />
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
          onChange={(e) => { setDraftUrl(e.target.value); stage({ pageType, researchMode, sourceUrl: e.target.value }); }}
        />
        {isHttpUrl(sourceUrl) && <a href={sourceUrl} target="_blank" rel="noreferrer" className="link">Mở bài cũ</a>}
      </label>}
      <ResearchModeField checked={researchMode} onChange={(checked) => stage({ pageType, researchMode: checked })} />
      {pending && (
        <div className="flex gap-2">
          <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void save({ pageType, researchMode, sourceUrl: pageType === "rewrite" ? sourceUrl : null })}>Lưu thiết lập</button>
          <button type="button" className="btn" disabled={saving} onClick={() => { setPending(null); setError(null); setDraftUrl(detail.sourceUrl ?? ""); }}>Hủy</button>
        </div>
      )}
      {saving && <span className="text-xs text-muted"><Spinner /> Đang lưu…</span>}
      {detail.outline && <p className="hint">Tạo lại dàn ý để áp dụng</p>}
      {error && <Problem message={error} />}
    </div>
  );
}

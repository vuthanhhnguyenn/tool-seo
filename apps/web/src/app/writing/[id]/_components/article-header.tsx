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
import { articleSteps, draftStats, WRITING_STEPS, type View, type WriteProgress } from "../_utils/steps";
import { PageTabs } from "./page-tabs";

/** Portal targets for draft tools and the live save indicator. */
export const ACTION_SLOT = "article-bar-actions";
export const SAVE_SLOT = "article-bar-save";
/** Where the reading page puts its one main button. */
export const MAIN_SLOT = "article-bar-main";

type Props = {
  detail: ArticleDetail;
  comparison?: ReactNode;
  mockDraft?: boolean;
  view: View;
  notice: string;
  /** Set while the AI writes the whole article. */
  progress: WriteProgress | null;
  openView: (view: View) => void;
  openChecks: () => void;
  openHistory: () => void;
  patch: (part: Partial<ArticleDetail>) => void;
  backHref?: string;
  backLabel?: string;
};

export function ArticleHeader({ detail, comparison, mockDraft, view, notice, progress, openView, openChecks, openHistory, patch, backHref = "/writing", backLabel = "Về danh sách bài viết" }: Props) {
  const blockers = openBlocking(detail.draftReport, detail.skips).length;
  const stats = draftStats(detail.draft);
  const hasDraft = detail.draft !== null;
  const reading = hasDraft && view === "main";
  const approved = detail.status === "approved" && detail.approvedVersionId === detail.draftVersionId;
  const steps = articleSteps({ hasDraft, approved });
  const usedImages = detail.images.filter((image) => image.selected !== false);
  const readyImages = usedImages.filter((image) => image.generatedImageId || image.publishedUrl || image.referenceUrl).length;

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
          <Link href={backHref} aria-label={backLabel} title={backLabel} className="reading-back">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
          </Link>
          {backHref.startsWith("/pipeline/") && (
            <Link href={backHref} className="btn btn-sm whitespace-nowrap shrink-0">
              Quy trình SEO
            </Link>
          )}
          <h1 className="reading-title" title={title}>{title}</h1>
          {(mockDraft || detail.mode === "mock" || detail.draft?.generationMode === "mock") && (
            <span className="badge badge-warn shrink-0" title="Bản nháp dùng dữ liệu giả">Giả lập</span>
          )}
          {reading && !progress && <PageTabs images={usedImages.length ? `${readyImages}/${usedImages.length}` : ""} />}
          <div id={SAVE_SLOT} className="reading-save-slot" hidden={!reading} />
          <div id={MAIN_SLOT} className="contents" />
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
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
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
              <div className="reading-tool-actions" role="group" aria-label="Nâng cao">
                <button type="button" className="btn btn-sm" onClick={() => { closeTools(true); openView(view === "outline" ? "main" : "outline"); }}>
                  {view === "outline" ? (hasDraft ? "Về bài viết" : "Đóng dàn ý") : "Dàn ý"}
                </button>
                {reading && (
                  <button type="button" className="btn btn-sm" onClick={() => { closeTools(true); openChecks(); }}>
                    {blockers ? `Kiểm tra chi tiết · ${blockers} lỗi chặn` : "Kiểm tra chi tiết"}
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => { closeTools(true); openHistory(); }}>Lịch sử phiên bản</button>
                {detail.sourceUrl && isHttpUrl(detail.sourceUrl) && (
                  <a className="btn btn-sm" href={detail.sourceUrl} target="_blank" rel="noreferrer">Mở bài nguồn</a>
                )}
              </div>
              <div id={ACTION_SLOT} className="reading-draft-actions" hidden={!reading} />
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
        <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
          <ol className="flow-steps" aria-label="Các bước viết bài">
            {steps.map((state, i) => (
              <li key={WRITING_STEPS[i]} data-state={state} aria-current={state === "active" ? "step" : undefined}>
                <span className="flow-mark" aria-hidden="true">
                  {state === "done"
                    ? <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path className="step-draw" pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                    : i + 1}
                </span>
                {WRITING_STEPS[i]}
              </li>
            ))}
          </ol>
          {view === "outline"
            ? <button type="button" className="text-link" onClick={() => openView("main")}>{hasDraft ? "Về bài viết" : "Đóng dàn ý"}</button>
            : approved ? <StatusBadge tone="done" label="Đã duyệt" />
            : stats && !progress && <span className="text-sm text-muted tabular-nums">{stats.words.toLocaleString("vi-VN")} từ</span>}
        </div>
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

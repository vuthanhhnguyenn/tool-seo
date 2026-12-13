"use client"; // loads one article and switches between outline, article and export

import { type DraftDoc, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { Problem } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import type { Tab, WriteProgress } from "../_utils/steps";
import { ArticleHeader } from "./article-header";
import { DraftEditor } from "./draft-editor";
import { ExportTab } from "./export-tab";
import { OutlineEditor } from "./outline-editor";
import { WritingOverview } from "./writing-overview";
import { VersionsDrawer } from "./versions-drawer";
import { flushPendingAutosaves } from "../_utils/use-autosave";
import { sameSkip } from "../_utils/draft-stream";
import { readingLayout } from "../_utils/layout";
import "./reading.css";

const hasDraftTab = (d: ArticleDetail) => ["writing", "draft", "approved"].includes(d.status);

export function Editor({ articleId }: { articleId: number }) {
  const router = useRouter();
  const [article, setDetail] = useState<ArticleDetail | null>(null);
  // Only anchored skips can follow the same passage into another draft.
  const detail = article && {
    ...article,
    skips: article.skips.filter(s => s.target || s.draftVersionId == null || s.draftVersionId === article.draftVersionId),
  };
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("outline");
  const [generation, setGeneration] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<WriteProgress | null>(null);
  const [history, setHistory] = useState(false);
  const [checksRequest, setChecksRequest] = useState(0);
  const navigating = useRef(false);
  const readingArea = useRef<HTMLDivElement>(null);
  const [readingWidth, setReadingWidth] = useState(0);
  const loaded = article !== null;

  useEffect(() => {
    const area = readingArea.current;
    if (!loaded || !area) return;
    const observer = new ResizeObserver(([entry]) => setReadingWidth(entry.contentRect.width));
    observer.observe(area);
    return () => observer.disconnect();
  }, [loaded]);

  useEffect(() => {
    function guardNavigation(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (!(event.target instanceof Element)) return;
      const anchor = event.target.closest<HTMLAnchorElement>("a[href]");
      if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self")) return;

      const destination = new URL(anchor.href, window.location.href);
      const current = new URL(window.location.href);
      if (destination.origin !== current.origin || (destination.pathname === current.pathname && destination.search === current.search)) return;

      if (destination.pathname === current.pathname) return;
      event.preventDefault();
      if (navigating.current) return;
      navigating.current = true;
      void flushPendingAutosaves().then((ok) => {
        if (ok) {
          navigating.current = false;
          router.push(`${destination.pathname}${destination.search}${destination.hash}`);
          return;
        }
        setNotice("Chưa lưu được thay đổi. Hãy thử lưu lại trước khi rời bài.");
        navigating.current = false;
      }).catch(() => {
        setNotice("Chưa xác nhận được thay đổi đã lưu. Hãy thử lại trước khi rời bài.");
        navigating.current = false;
      });
    }

    document.addEventListener("click", guardNavigation, true);
    return () => document.removeEventListener("click", guardNavigation, true);
  }, [router]);

  useEffect(() => {
    let active = true;
    callBe(ArticleDetailSchema, `writing/articles/${articleId}`)
      .then((got) => {
        if (!active) return;
        setDetail(got);
        setError(null);
        if (got.draft) setTab("draft");
      })
      .catch((cause) => active && setError(errorMessage(cause)));
    return () => {
      active = false;
    };
  }, [articleId, attempt]);

  // The article changed as a whole: the editors start again from it.
  const replace = useCallback((next: ArticleDetail, message = "") => {
    setDetail((current) => ({ ...next, researchMode: next.researchMode ?? current?.researchMode }));
    setAutoStart(false);
    setNotice(message);
    setGeneration((g) => g + 1);
  }, []);

  const patch = useCallback((part: Partial<ArticleDetail>) => setDetail((d) => d && { ...d, ...part }), []);

  const draftSaved = useCallback((draft: DraftDoc, draftReport: RuleReportDto, draftVersionId: number) => {
    setDetail((d) => d && { ...d, draft, draftReport, draftVersionId, approvedVersionId: null, status: "draft" });
  }, []);

  const saved = useCallback((outline: OutlineDoc, outlineReport: RuleReportDto, outlineVersionId: number) => {
    setDetail((d) => d && { ...d, outline, outlineReport, outlineVersionId, approvedVersionId: null, status: d.draft ? "draft" : "outline_review" });
  }, []);

  const approved = useCallback(
    (next: ArticleDetail) => {
      replace(next);
      setAutoStart(true);
      setTab("draft");
    },
    [replace],
  );

  if (!detail)
    // The way back stays while loading or failed, so the user is never stranded.
    return (
      <section className="card flex flex-col gap-3">
        <Link href="/writing" className="link self-start">← Danh sách bài viết</Link>
        {error ? (
          <>
            <h1 className="text-lg font-semibold">Không tải được bài viết #{articleId}</h1>
            <Problem message={error} retry={() => setAttempt((a) => a + 1)} />
          </>
        ) : (
          <div role="status" aria-label="Đang tải bài viết" className="flex flex-col gap-2">
            <h1 className="text-lg font-semibold">Đang tải bài viết #{articleId}</h1>
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        )}
      </section>
    );

  // Step bar: 0 outline, 1 write, 2 check (the checks sit beside the draft), 3 approve and export.
  async function afterSave(action: () => void) {
    if (!(await flushPendingAutosaves())) {
      setNotice("Chưa lưu được thay đổi. Hãy thử lưu lại trước khi tiếp tục.");
      return;
    }
    setNotice("");
    action();
  }

  const openStep = (index: number) => {
    if (index === 3) {
      void afterSave(() => { setTab("export"); window.scrollTo(0, 0); });
      return;
    }
    if (index !== 2) window.scrollTo(0, 0);
    if (index === 0) setTab("outline");
    else {
      setTab("draft");
      if (index === 2) setChecksRequest((n) => n + 1);
    }
  };

  const findings = detail.draftReport?.findings ?? [];
  const needsReview = findings.some((finding) => !detail.skips.some((skip) => sameSkip(finding, skip, findings)));
  const { toc, rail } = readingLayout(readingWidth, needsReview);

  return (
    <div ref={readingArea} className="reading-editor" data-toc={toc} data-rail={rail}>
      <ArticleHeader detail={detail} tab={tab} notice={notice} progress={progress} openStep={openStep} openHistory={() => void afterSave(() => setHistory(true))} patch={patch} />
      {/* Kept mounted so unsaved typing survives switching tabs. */}
      <div hidden={tab !== "outline"}>
        <OutlineEditor key={generation} detail={{ ...detail, skips: article!.skips.filter(s =>
          !s.target && (s.draftVersionId == null || s.draftVersionId === detail.outlineVersionId)
        ) }} replace={replace} patch={patch} saved={saved} approved={approved} />
      </div>
      {hasDraftTab(detail) && (
        <div hidden={tab !== "draft"}>
          <DraftEditor key={generation} detail={detail} autoStart={autoStart} replace={replace} saved={draftSaved} patch={patch} checksRequest={checksRequest} onProgress={setProgress} />
        </div>
      )}
      {tab === "export" && (
        <ExportTab
          key={detail.draftVersionId}
          detail={detail}
          patch={patch}
          openDraft={() => openStep(1)}
          overview={<WritingOverview detail={detail} openChecks={() => openStep(2)} />}
        />
      )}
      {history && <VersionsDrawer articleId={detail.id} close={() => setHistory(false)} restored={replace} />}
    </div>
  );
}

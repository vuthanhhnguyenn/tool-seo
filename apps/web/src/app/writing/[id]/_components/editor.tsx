"use client"; // loads one article and switches between outline, article and export

import { type DraftDoc, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { Problem } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import type { View, WriteProgress } from "../_utils/steps";
import { ArticleHeader } from "./article-header";
import { DraftEditor, type ChecksRequest } from "./draft-editor";
import { ExportTab } from "./export-tab";
import { OutlineEditor } from "./outline-editor";
import { WritingOverview } from "./writing-overview";
import { VersionsDrawer } from "./versions-drawer";
import { flushPendingAutosaves } from "../_utils/use-autosave";
import { readingLayout } from "../_utils/layout";
import { TONES } from "../../_components/style-fields";
import { readingAnchor, restoredScrollTop, type ReadingAnchor } from "../_utils/compare";
import { groupedSections } from "../_utils/variant-sections";
import { VariantCompare } from "./variant-compare";
import { WriteScreen } from "./write-screen";
import { PAGE_PARTS } from "./page-tabs";
import { KeywordSpelling } from "./keyword-spelling";
import { PresenceBar } from "./presence-bar";
import { usePresence } from "../../_utils/use-presence";
import { useWritingComparison } from "./use-writing-comparison";
import "./reading.css";

function sectionPositions(area: HTMLElement) {
  return Array.from(area.querySelectorAll<HTMLElement>("[data-writing-section-id]"), (section) => ({
    sectionId: section.dataset.writingSectionId!,
    top: section.getBoundingClientRect().top,
  }));
}

function toolbarBottom(area: HTMLElement) {
  return area.querySelector(".reading-topbar")?.getBoundingClientRect().bottom ?? 0;
}

export function Editor({ articleId, linkedGroupId, incomingAnchor }: {
  articleId: number;
  linkedGroupId?: string;
  incomingAnchor?: ReadingAnchor | null;
}) {
  const router = useRouter();
  // Not window.location: on a client navigation the first render comes before the address changes.
  const query = useSearchParams();
  const [article, setDetail] = useState<ArticleDetail | null>(null);
  // Only anchored skips can follow the same passage into another draft.
  const detail = useMemo(() => article && {
    ...article,
    skips: article.skips.filter(s => s.target || s.draftVersionId == null || s.draftVersionId === article.draftVersionId),
  }, [article]);
  const outlineDetail = useMemo(() => article && {
    ...article,
    skips: article.skips.filter(s => !s.target && (s.draftVersionId == null || s.draftVersionId === article.outlineVersionId)),
  }, [article]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(() => (query.get("autostart") === "outline" ? "outline" : "main"));
  /** Built on first use, then kept so that unsaved typing survives. */
  const [outlineOpened, setOutlineOpened] = useState(view === "outline");
  /** "Lập dàn ý" was pressed on the start card: the outline editor starts at once. */
  const [outlineNow, setOutlineNow] = useState(false);
  /** The start card is writing the article. */
  const [cardWriting, setCardWriting] = useState(false);
  /** "?autostart=draft": the user already pressed "Viết bài". "outline" belongs to the outline editor. */
  const [writeNow, setWriteNow] = useState(() => query.get("autostart") === "draft");
  const startsWriting = useRef(writeNow);
  const [generation, setGeneration] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [autoStart, setAutoStart] = useState(false);
  const [notice, setNotice] = useState("");
  const [progress, setProgress] = useState<WriteProgress | null>(null);
  const [history, setHistory] = useState(false);
  const [checksRequest, setChecksRequest] = useState<ChecksRequest>({ count: 0, detailed: false });
  const [pipelineId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const fromUrl = query.get("pipelineId");
    const key = `writing-pipeline-${articleId}`;
    if (fromUrl) {
      window.sessionStorage.setItem(key, fromUrl);
      return fromUrl;
    }
    return window.sessionStorage.getItem(key);
  });
  const navigating = useRef(false);
  const readingArea = useRef<HTMLDivElement>(null);
  const [readingWidth, setReadingWidth] = useState(0);
  const loaded = article !== null;
  const latestVersion = useRef<number | null>(null);
  const pendingAnchor = useRef(incomingAnchor);
  const presence = usePresence(articleId);
  const heldByAi = presence.runs.some((run) => run.articleId === articleId);
  const writing = useWritingComparison(articleId, article ? article.variantGroupId ?? linkedGroupId : undefined);
  const grouped = Boolean(writing.group);
  const comparing = grouped && view === "main" && readingWidth >= 1280 && writing.peer !== null;

  useLayoutEffect(() => {
    const area = readingArea.current;
    const anchor = pendingAnchor.current;
    if (!area || !anchor || !grouped || view !== "main") return;
    const frame = requestAnimationFrame(() => {
      pendingAnchor.current = null;
      const top = restoredScrollTop(sectionPositions(area), anchor, toolbarBottom(area), window.scrollY);
      window.scrollTo({ top: top ?? 0, behavior: "instant" });
      if (top === null) setNotice("Bản này thiếu mục đang đọc.");
    });
    return () => cancelAnimationFrame(frame);
  }, [grouped, view, generation, comparing]);

  useEffect(() => {
    const area = readingArea.current;
    if (!loaded || !area) return;
    const observer = new ResizeObserver(([entry]) => setReadingWidth(entry.contentRect.width));
    observer.observe(area);
    return () => observer.disconnect();
  }, [loaded]);

  // Once: a reload must not start the article again.
  useEffect(() => {
    if (!loaded) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("autostart") !== "draft") return;
    url.searchParams.delete("autostart");
    window.history.replaceState(null, "", url);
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
        latestVersion.current = got.draftVersionId;
        // An outline waiting for approval is what the person came for.
        if (got.outline && !got.draft && !got.runError && !startsWriting.current) {
          setOutlineOpened(true);
          setView("outline");
        }
        setDetail(got);
        setError(null);
      })
      .catch((cause) => active && setError(errorMessage(cause)));
    return () => {
      active = false;
    };
  }, [articleId, attempt]);

  // The article changed as a whole: the editors start again from it.
  const replace = useCallback((next: ArticleDetail, message = "") => {
    latestVersion.current = next.draftVersionId;
    setDetail((current) => ({ ...next, researchMode: next.researchMode ?? current?.researchMode }));
    setAutoStart(false);
    setNotice(message);
    setGeneration((g) => g + 1);
  }, []);

  const patch = useCallback((part: Partial<ArticleDetail>) => setDetail((d) => d && { ...d, ...part }), []);

  const draftSaved = useCallback((draft: DraftDoc, draftReport: RuleReportDto, draftVersionId: number) => {
    latestVersion.current = draftVersionId;
    setDetail((d) => d && { ...d, draft, draftReport, draftVersionId, approvedVersionId: null, status: "draft" });
  }, []);

  const saved = useCallback((outline: OutlineDoc, outlineReport: RuleReportDto, outlineVersionId: number) => {
    setDetail((d) => d && { ...d, outline, outlineReport, outlineVersionId, approvedVersionId: null, status: d.draft ? "draft" : "outline_review" });
  }, []);

  const approved = useCallback(
    (next: ArticleDetail) => {
      replace(next);
      setAutoStart(true);
      setView("main");
      window.scrollTo(0, 0);
    },
    [replace],
  );

  /** The AI stopped: show the article, or the outline when that is all there is. */
  const written = useCallback((next: ArticleDetail) => {
    replace(next);
    if (next.outline && !next.draft && !next.runError) setOutlineOpened(true);
    setView(next.outline && !next.draft && !next.runError ? "outline" : "main");
    window.scrollTo(0, 0);
  }, [replace]);

  const openView = useCallback((next: View) => {
    // The click paints first; building the other view follows.
    startTransition(() => {
      if (next === "outline") setOutlineOpened(true);
      setView(next);
    });
    window.scrollTo(0, 0);
  }, []);
  const openChecks = useCallback((detailed: boolean) => {
    setView("main");
    setChecksRequest((last) => ({ count: last.count + 1, detailed }));
  }, []);

  /** Saves what is still being typed and returns the version a person then approves. */
  const settle = useCallback(async () => ((await flushPendingAutosaves()) ? latestVersion.current : null), []);

  const group = writing.group;
  const peer = group?.variants.find((variant) => variant.articleId === writing.peer?.id);
  const peerLabel = comparing && peer ? TONES[peer.voice] : undefined;
  const snapshot = group?.snapshot?.sections;
  const draftComparison = useMemo(() => (grouped && detail
    ? { sectionIds: groupedSections(detail, snapshot).map(({ sectionId }) => sectionId), peerLabel, peerSections: writing.peerSections }
    : undefined), [grouped, detail, snapshot, peerLabel, writing.peerSections]);

  if (!detail)
    // The way back stays while loading or failed, so the user is never stranded.
    return (
      <section className="card flex flex-col gap-3">
        <Link href="/writing" className="link self-start">Danh sách bài viết</Link>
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

  async function afterSave(action: () => void) {
    if (!(await flushPendingAutosaves())) {
      setNotice("Chưa lưu được thay đổi. Hãy thử lưu lại trước khi tiếp tục.");
      return;
    }
    setNotice("");
    action();
  }

  const { toc, rail } = readingLayout(readingWidth, !comparing);
  const getReadingAnchor = () => {
    const area = readingArea.current;
    return area && view === "main" ? readingAnchor(sectionPositions(area), toolbarBottom(area)) : null;
  };
  const comparison = group && detail.draft && (
    <VariantCompare
      variants={group.variants.map(({ articleId, voice, mode }) => ({ articleId, label: TONES[voice], mock: mode === "mock" }))}
      viewedId={detail.id}
      selectedId={group.selectedArticleId}
      approvedId={group.approvedArticleId}
      disabled={progress !== null || writing.loadingPeer}
      flush={flushPendingAutosaves}
      getReadingAnchor={getReadingAnchor}
      onView={writing.view}
      onSelect={(_, confirm) => writing.select(latestVersion.current, confirm)}
      sideBySide={view === "main" && readingWidth >= 1280 && group.variants.length > 1 ? {
        open: comparing,
        toggle: async () => {
          pendingAnchor.current = getReadingAnchor();
          try { await writing.togglePeer(); }
          catch (cause) { pendingAnchor.current = null; throw cause; }
        },
      } : undefined}
    />
  );

  const heldRun = presence.runs.find((run) => run.articleId === articleId);
  const aiWriting = autoStart || progress !== null || cardWriting
    || Boolean(heldRun && !detail.draft && detail.outline && !/dàn ý/i.test(heldRun.message));

  return (
    <div ref={readingArea} className="reading-editor" data-toc={toc && !comparing} data-rail={rail} data-compact={readingWidth > 0 && readingWidth < 860}>
      <ArticleHeader detail={detail} comparison={comparison}
        backHref={pipelineId ? `/pipeline/${encodeURIComponent(pipelineId)}` : `/writing/new?fromArticle=${articleId}`}
        backLabel={pipelineId ? "Quay lại Quy trình SEO" : "Quay lại form nhập viết bài"}
        mockDraft={group?.variants.some(({ articleId, mode }) => articleId === detail.id && mode === "mock")} view={view} notice={notice} progress={progress} writing={aiWriting} openView={openView} openChecks={() => openChecks(true)} openHistory={() => void afterSave(() => setHistory(true))} patch={patch} />
      <PresenceBar articleId={articleId} presence={presence} onFinished={() => {
        void callBe(ArticleDetailSchema, `writing/articles/${articleId}`).then((next) => {
          if (Boolean(next.draft) === Boolean(detail.draft) && Boolean(next.outline) === Boolean(detail.outline)) replace(next);
          else written(next);
        }).catch((cause) => setNotice(errorMessage(cause)));
      }} />
      {!aiWriting && !heldByAi && !grouped && (
        <KeywordSpelling detail={detail} typed={query.get("typed")} settle={flushPendingAutosaves} renamed={replace} />
      )}
      {outlineOpened && (
        <div hidden={view !== "outline"} inert={heldByAi} className={heldByAi ? "opacity-50" : undefined}>
          <OutlineEditor key={generation} detail={outlineDetail!} replace={replace} patch={patch} saved={saved} approved={approved} visible={view === "outline" && !heldByAi} generateNow={outlineNow} />
        </div>
      )}
      {!detail.draft && !autoStart && !heldByAi && (
        <div hidden={view !== "main"}>
          <WriteScreen detail={outlineDetail!} autoStart={writeNow} started={() => setWriteNow(false)} running={setCardWriting} finished={written} openOutline={(create) => { if (create) setOutlineNow(true); openView("outline"); }} />
        </div>
      )}
      {(detail.draft || autoStart) && (
        <div hidden={view !== "main"} inert={heldByAi} className={`flex flex-col gap-10 ${heldByAi ? "opacity-50" : ""}`}>
          <div id={PAGE_PARTS.article} className="page-part">
            <DraftEditor key={generation} detail={detail} autoStart={autoStart} replace={replace} saved={draftSaved} patch={patch} checksRequest={checksRequest} onProgress={setProgress} comparison={draftComparison} />
          </div>
          {detail.draft && progress === null && (
            <ExportTab
              detail={detail}
              patch={patch}
              visible={view === "main"}
              settle={settle}
              openChecks={() => openChecks(false)}
              group={group}
              groupRequired={Boolean(detail.variantGroupId)}
              onGroupConflict={writing.showConflict}
              onGroupApproved={async () => { await writing.reloadGroup(); }}
              overview={<WritingOverview detail={detail} openChecks={() => openChecks(false)} />}
            />
          )}
        </div>
      )}
      {history && <VersionsDrawer articleId={detail.id} close={() => setHistory(false)} restored={replace} />}
    </div>
  );
}

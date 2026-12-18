"use client"; // loads one article and switches between outline, article and export

import { LinkSuggestionsSchema, OutlineSavedSchema, type DraftDoc, type OutlineDoc, type RuleReportDto } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { Problem } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { acceptSuggestion } from "../_utils/links";
import type { Tab, WriteProgress } from "../_utils/steps";
import { ArticleHeader } from "./article-header";
import { DraftEditor } from "./draft-editor";
import { ExportTab } from "./export-tab";
import { OutlineEditor } from "./outline-editor";
import { WritingOverview } from "./writing-overview";
import { VersionsDrawer } from "./versions-drawer";
import { flushPendingAutosaves } from "../_utils/use-autosave";
import { openBlocking, sameSkip } from "../_utils/draft-stream";
import { readingLayout } from "../_utils/layout";
import { TONES } from "../../_components/style-fields";
import { readingAnchor, restoredScrollTop, type ReadingAnchor } from "../_utils/compare";
import { groupedSections } from "../_utils/variant-sections";
import { VariantCompare } from "./variant-compare";
import { useWritingComparison } from "./use-writing-comparison";
import "./reading.css";

const hasDraftTab = (d: ArticleDetail) => ["writing", "draft", "approved"].includes(d.status);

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
  const [pipelineId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const fromUrl = new URLSearchParams(window.location.search).get("pipelineId");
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
  const writing = useWritingComparison(articleId, article ? article.variantGroupId ?? linkedGroupId : undefined);
  const grouped = Boolean(writing.group);
  const comparing = grouped && tab === "draft" && readingWidth >= 1280 && writing.peer !== null;

  useLayoutEffect(() => {
    const area = readingArea.current;
    const anchor = pendingAnchor.current;
    if (!area || !anchor || !grouped || tab !== "draft") return;
    const frame = requestAnimationFrame(() => {
      pendingAnchor.current = null;
      const top = restoredScrollTop(sectionPositions(area), anchor, toolbarBottom(area), window.scrollY);
      window.scrollTo({ top: top ?? 0, behavior: "instant" });
      if (top === null) setNotice("Bản này thiếu mục đang đọc.");
    });
    return () => cancelAnimationFrame(frame);
  }, [grouped, tab, generation, comparing]);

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
        latestVersion.current = got.draftVersionId;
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
    latestVersion.current = next.draftVersionId;
    setDetail((current) => ({ ...next, researchMode: next.researchMode ?? current?.researchMode }));
    setAutoStart(false);
    setNotice(message);
    setGeneration((g) => g + 1);
    if (typeof window !== "undefined" && next.draft && next.draft.incomplete.length === 0) {
      const autoExportKey = `pipeline-auto-export-${next.id}`;
      if (window.sessionStorage.getItem(autoExportKey) === "1") {
        window.sessionStorage.removeItem(autoExportKey);
        void (async () => {
          let current = next;
          // Auto-attach valid internal links when none exist yet so Rank Math internal-link passes.
          if (current.draft && !current.draft.links.some((l) => l.kind === "internal")) {
            try {
              const existingSuggestions =
                current.draft.linkSuggestions?.versionId === current.draftVersionId
                  ? current.draft.linkSuggestions.suggestions
                  : null;
              const suggestions = existingSuggestions
                ?? (await callBe(
                  LinkSuggestionsSchema,
                  `writing/articles/${current.id}/draft/links/suggest`,
                  jsonBody("POST", {}),
                )).suggestions;
              const internalSuggestions = suggestions.filter((s) => s.kind === "internal").slice(0, 5);
              let mergedLinks = current.draft.links;
              for (const s of internalSuggestions) {
                mergedLinks = acceptSuggestion(mergedLinks, s);
              }
              if (mergedLinks.length > current.draft.links.length) {
                const savedLinks = await callBe(
                  OutlineSavedSchema,
                  `writing/articles/${current.id}/draft/links`,
                  jsonBody("PUT", { links: mergedLinks }),
                );
                current = {
                  ...current,
                  draft: { ...current.draft, links: mergedLinks },
                  draftReport: savedLinks.report,
                  draftVersionId: savedLinks.versionId,
                  approvedVersionId: null,
                };
                latestVersion.current = savedLinks.versionId;
                setDetail((prev) => (prev ? { ...current, researchMode: current.researchMode ?? prev.researchMode } : current));
                setNotice(
                  [message, `Đã tự gắn ${mergedLinks.length} liên kết nội bộ.`].filter(Boolean).join(" "),
                );
              }
            } catch {
              // Non-blocking: proceed even if link suggestions fail or none apply.
            }
          }
          const blockers = openBlocking(current.draftReport, current.skips).length;
          if (blockers === 0) {
            setTab("export");
            window.scrollTo(0, 0);
          }
        })();
      }
    }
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
  const { toc, rail } = readingLayout(readingWidth, needsReview && !comparing);
  const group = writing.group;
  const draftSections = group ? groupedSections(detail, group.snapshot?.sections) : [];
  const peer = group?.variants.find((variant) => variant.articleId === writing.peer?.id);
  const getReadingAnchor = () => {
    const area = readingArea.current;
    return area && tab === "draft" ? readingAnchor(sectionPositions(area), toolbarBottom(area)) : null;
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
      sideBySide={tab === "draft" && readingWidth >= 1280 && group.variants.length > 1 ? {
        open: comparing,
        toggle: async () => {
          pendingAnchor.current = getReadingAnchor();
          try { await writing.togglePeer(); }
          catch (cause) { pendingAnchor.current = null; throw cause; }
        },
      } : undefined}
    />
  );

  return (
    <div ref={readingArea} className="reading-editor" data-toc={toc && !comparing} data-rail={rail}>
      <ArticleHeader detail={detail} comparison={comparison}
        backHref={pipelineId ? `/pipeline/${encodeURIComponent(pipelineId)}` : "/writing"}
        backLabel={pipelineId ? "Quay lại Quy trình SEO" : "Về danh sách bài viết"}
        mockDraft={group?.variants.some(({ articleId, mode }) => articleId === detail.id && mode === "mock")} tab={tab} notice={notice} progress={progress} openStep={openStep} openHistory={() => void afterSave(() => setHistory(true))} patch={patch} />
      {/* Kept mounted so unsaved typing survives switching tabs. */}
      <div hidden={tab !== "outline"}>
        <OutlineEditor key={generation} detail={{ ...detail, skips: article!.skips.filter(s =>
          !s.target && (s.draftVersionId == null || s.draftVersionId === detail.outlineVersionId)
        ) }} replace={replace} patch={patch} saved={saved} approved={approved} />
      </div>
      {hasDraftTab(detail) && (
        <div hidden={tab !== "draft"}>
          <DraftEditor key={generation} detail={detail} autoStart={autoStart} replace={replace} saved={draftSaved} patch={patch} checksRequest={checksRequest} onProgress={setProgress}
            comparison={group ? { sectionIds: draftSections.map(({ sectionId }) => sectionId),
              peerLabel: comparing && peer ? TONES[peer.voice] : undefined, peerSections: writing.peerSections } : undefined}
          />
        </div>
      )}
      {tab === "export" && (
        <ExportTab
          key={detail.draftVersionId}
          detail={detail}
          patch={patch}
          openDraft={() => openStep(1)}
          group={group}
          groupRequired={Boolean(detail.variantGroupId)}
          onGroupConflict={writing.showConflict}
          onGroupApproved={async () => { await writing.reloadGroup(); }}
          overview={<WritingOverview detail={detail} openChecks={() => openStep(2)} />}
        />
      )}
      {history && <VersionsDrawer articleId={detail.id} close={() => setHistory(false)} restored={replace} />}
    </div>
  );
}

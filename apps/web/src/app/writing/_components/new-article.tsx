"use client";

import {
  ClusterHandoffSchema,
  ArticleSeriesResultSchema,
  ProductGroupSchema,
  TopicSnapshotTargetSchema,
  RewritePreviewSchema,
  WritingStyleSchema,
  type Intent,
  type IntentLayout,
  type ArticleSeriesResult,
  type RewritePreview,
  type WritingStyle,
  MAX_INTENTS,
} from "@seo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { confirmProduct } from "@/lib/confirm-product";
import { lockedMessage, myClaude, openMyClaude } from "@/lib/my-claude";
import { jsonBody, useList } from "@/lib/use-load";
import { button, Card, field, Problem, primary, Spinner } from "../../_components/ui";
import { INTENT } from "../../research/_components/labels";
import { parseWritingQuery, MAX_SECONDARY } from "../../research/[id]/_utils/pick-plan";
import { canApplyAutofill, canApplyPreview, fillUntouched, prepareArticle, type ArticleForm } from "../_utils/article-form";
import { toggleIntent } from "../_utils/intent-pick";
import { ARTICLE_TYPES, ArticleDetailSchema, isHttpUrl, type ArticleDetail, type PageType } from "../_utils/article-contract";
import { SlidingTabs } from "../../_components/sliding-tabs";
import { findPastReading, planFromReading, readTopPages, type PastReading } from "../_utils/top-reading";
import { ArticleWait } from "./article-wait";
import { SeriesStarted } from "./series-started";
import { ToneField, TONES } from "./style-fields";
import { ClaudeWriting, type ClaudeJob } from "./claude-writing";
import { ModelPicker, useMyClaude } from "./model-picker";

const Groups = ProductGroupSchema.array();

function parseLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const STYLE_KEY = "writing:last-style";
const DRAFT_KEY = "writing:last-form-draft";

type SavedFormDraft = {
  focusKeyword: string;
  secondaryText: string;
  intents: Intent[];
  notes: string;
  groupId: number | null;
  intentLayout: IntentLayout;
  pageType: PageType;
  sourceUrl: string;
  researchMode: boolean;
  questionsText: string;
  facts: string;
};

export function NewArticle() {
  const query = useSearchParams().toString();
  const [reset, setReset] = useState<{ query: string; count: number } | null>(null);
  const [style, setStyle] = useState(() => WritingStyleSchema.parse({}));
  const resetCount = reset?.query === query ? reset.count : 0;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const saved = WritingStyleSchema.safeParse(JSON.parse(localStorage.getItem(STYLE_KEY) ?? "null"));
        if (saved.success) setStyle(saved.data);
      } catch { /* Storage may be disabled. */ }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const [job, setJob] = useState<ClaudeJob | null>(null);
  // "?claude=<id>" picks up an article being written after a reload.
  const running = new URLSearchParams(query).get("claude");
  const router = useRouter();

  function changeStyle(next: WritingStyle) {
    setStyle(next);
    if (WritingStyleSchema.safeParse(next).success) {
      try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
    }
  }

  if (job || running)
    return (
      <ClaudeWriting
        job={job ?? { threadId: running! }}
        onBack={() => {
          setJob(null);
          router.replace("/writing/new?restore=1");
        }}
      />
    );
  return (
    <ArticleFormView
      onClaude={setJob}
      key={JSON.stringify([query, resetCount])}
      query={resetCount ? "" : query}
      style={style}
      onStyleChange={changeStyle}
      onReset={() => setReset({ query, count: resetCount + 1 })}
    />
  );
}

function ArticleFormView({ onClaude, query, style, onStyleChange, onReset }: {
  onClaude: (job: ClaudeJob) => void;
  query: string;
  style: WritingStyle;
  onStyleChange: (next: WritingStyle) => void;
  onReset: () => void;
}) {
  const groups = useList(Groups, "catalog/groups");
  const claudeModel = useMyClaude();
  const router = useRouter();
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const params = new URLSearchParams(query);
  const prefill = parseWritingQuery(params);
  const requestedCluster = Number(params.get("clusterId"));
  const clusterId = Number.isSafeInteger(requestedCluster) && requestedCluster > 0 ? requestedCluster : null;
  const [fields, setFields] = useState<{ focusKeyword: string; secondaryText: string; intents: Intent[]; notes: string }>({
    focusKeyword: prefill.focus,
    secondaryText: prefill.secondary.join("\n"),
    intents: prefill.intents.length > 0 ? prefill.intents : ["informational"],
    notes: "",
  });
  const { focusKeyword, secondaryText, intents, notes } = fields;
  const dirty = useRef(new Set<keyof typeof fields>());
  const submitLock = useRef(false);
  /** "Viết luôn" was pressed: the article is written without a person approving the outline. */
  const writeDirectly = useRef(false);
  const askedDirect = useRef(false);
  const [clusterAttempt, setClusterAttempt] = useState(0);
  const [clusterError, setClusterError] = useState<string | null>(null);
  const [loadedClusterAttempt, setLoadedClusterAttempt] = useState(-1);
  const loadingCluster = clusterId !== null && !prefill.focus && loadedClusterAttempt !== clusterAttempt && !clusterError;
  const topicRevision = useRef(0);

  function edit<K extends keyof typeof fields>(key: K, value: (typeof fields)[K]) {
    dirty.current.add(key);
    if (key === "focusKeyword") topicRevision.current += 1;
    setFields((current) => ({ ...current, [key]: value }));
  }

  useEffect(() => {
    if (clusterId === null || prefill.focus) return;
    let active = true;
    const revision = topicRevision.current;
    void callBe(ClusterHandoffSchema, "research/clusters/" + clusterId + "/handoff").then((cluster) => {
      if (!active) return;
      if (canApplyAutofill(revision, topicRevision.current, cluster.clusterId, clusterId) && !dirty.current.has("focusKeyword") && !submitLock.current) {
        setFields((current) => fillUntouched(current, {
          focusKeyword: cluster.focusKeyword,
          secondaryText: cluster.secondaryKeywords.slice(0, MAX_SECONDARY).join("\n"),
          intents: cluster.intent ? [cluster.intent] : undefined,
        }, dirty.current));
      }
      setLoadedClusterAttempt(clusterAttempt);
    }).catch((cause) => {
      if (active) setClusterError(errorMessage(cause));
    });
    return () => { active = false; };
  }, [clusterId, clusterAttempt, prefill.focus]);

  const [groupId, setGroupId] = useState<number | null>(prefill.groupId);
  const groupStillExists = groupId !== null && (groups.data?.some((g) => g.id === groupId) ?? true);
  const currentGroup = groupStillExists ? groupId : null;
  const [intentLayout, setIntentLayout] = useState<IntentLayout>("blocks");
  const [pageType, setPageType] = useState<PageType>("blog");
  const [productMode, setProductMode] = useState<"in_stock" | "custom">("in_stock");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourcePreview, setSourcePreview] = useState<{ url: string; data: RewritePreview } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [researchMode, setResearchMode] = useState(false);
  const [questionsText, setQuestionsText] = useState("");
  const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [readTop, setReadTop] = useState(true);
  const readsTop = readTop && pageType !== "rewrite";
  /** The article gets the usual length of the pages that rank, known once they are read. */
  const [topLength, setTopLength] = useState(true);
  const followsTop = readsTop && topLength;
  /** What the reading of the top pages is doing now; null when it is not running. */
  const [reading, setReading] = useState<string | null>(null);
  /** The top pages were already read for this keyword, here or on the pipeline page: that reading is paid for. */
  const [pastReading, setPastReading] = useState<{ keyword: string; found: PastReading | null } | null>(null);
  const [readAgain, setReadAgain] = useState(false);
  const keywordNow = focusKeyword.trim();
  const past = pastReading?.keyword === keywordNow ? pastReading.found : null;
  useEffect(() => {
    if (!readsTop || !keywordNow) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void findPastReading(keywordNow).then((found) => {
        if (!active) return;
        setPastReading({ keyword: keywordNow, found });
        setReadAgain(false);
      });
    }, 600);
    return () => { active = false; window.clearTimeout(timer); };
  }, [readsTop, keywordNow]);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ArticleDetail | null>(null);
  /** More than one: the AI writes that many whole articles, each from its own angle. */
  const [count, setCount] = useState(1);
  const [series, setSeries] = useState<ArticleSeriesResult | null>(null);
  const many = count > 1 && pageType !== "rewrite";
  const previewRequest = useRef(0);

  const shouldRestore = params.get("restore") === "1";
  const fromArticleRaw = Number(params.get("fromArticle"));
  const fromArticleId = Number.isSafeInteger(fromArticleRaw) && fromArticleRaw > 0 ? fromArticleRaw : null;

  useEffect(() => {
    if (!fromArticleId) return;
    let active = true;
    void callBe(ArticleDetailSchema, `writing/articles/${fromArticleId}`)
      .then((art) => {
        if (!active) return;
        setFields({
          focusKeyword: art.focusKeyword ?? "",
          secondaryText: (art.secondaryKeywords ?? []).join("\n"),
          intents: art.intents && art.intents.length > 0 ? art.intents : [art.intent],
          notes: art.notes ?? "",
        });
        setGroupId(art.groupId ?? null);
        if (art.intentLayout === "blocks" || art.intentLayout === "mixed") setIntentLayout(art.intentLayout);
        setPageType(art.pageType);
        setSourceUrl(art.sourceUrl ?? "");
        setResearchMode(Boolean(art.researchMode));
        setQuestionsText((art.questions ?? []).join("\n"));
        setFacts(art.facts ?? "");
      })
      .catch(() => {
        // Fallback silently if article cannot be loaded
      });
    return () => { active = false; };
  }, [fromArticleId]);

  useEffect(() => {
    if (!shouldRestore || fromArticleId) return;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.sessionStorage.getItem(DRAFT_KEY);
        if (!raw) return;
        const saved = JSON.parse(raw) as Partial<SavedFormDraft>;
        setFields({
          focusKeyword: typeof saved.focusKeyword === "string" ? saved.focusKeyword : "",
          secondaryText: typeof saved.secondaryText === "string" ? saved.secondaryText : "",
          intents: Array.isArray(saved.intents) && saved.intents.length > 0 ? saved.intents : ["commercial"],
          notes: typeof saved.notes === "string" ? saved.notes : "",
        });
        if (typeof saved.groupId === "number" || saved.groupId === null) setGroupId(saved.groupId ?? null);
        if (saved.intentLayout === "blocks" || saved.intentLayout === "mixed") setIntentLayout(saved.intentLayout);
        if (saved.pageType === "blog" || saved.pageType === "product" || saved.pageType === "rewrite") setPageType(saved.pageType);
        if (typeof saved.sourceUrl === "string") setSourceUrl(saved.sourceUrl);
        if (typeof saved.researchMode === "boolean") setResearchMode(saved.researchMode);
        if (typeof saved.questionsText === "string") setQuestionsText(saved.questionsText);
        if (typeof saved.facts === "string") setFacts(saved.facts);
      } catch {
        // Ignore corrupt or unavailable sessionStorage
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [shouldRestore, fromArticleId]);

  const linkQuery = style.addLinks && focusKeyword.trim() ? JSON.stringify({
    focusKeyword: focusKeyword.trim(),
    secondaryKeywords: parseLines(secondaryText),
    sourceUrl: pageType === "rewrite" ? sourceUrl.trim() : null,
  }) : "";
  const [excludedLinks] = useState<{ focus: string; urls: string[] }>({ focus: "", urls: [] });
  const excluded = excludedLinks.focus === focusKeyword.trim() ? excludedLinks.urls : [];
  const [linkPlan, setLinkPlan] = useState<{
    query: string;
    targets: Array<ReturnType<typeof TopicSnapshotTargetSchema.parse>>;
    error?: string;
  }>();
  const currentPlan = linkQuery && linkPlan?.query === linkQuery ? linkPlan : undefined;
  const selectedLinks = currentPlan?.targets.map(target => target.url).filter(url => !excluded.includes(url));
  useEffect(() => {
    if (!linkQuery) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const targets = await callBe(TopicSnapshotTargetSchema.array(), "writing/articles/idea-links", {
          method: "POST", headers: { "content-type": "application/json" }, body: linkQuery,
        });
        if (active) setLinkPlan({ query: linkQuery, targets });
      } catch (cause) {
        if (active) setLinkPlan({ query: linkQuery, targets: [], error: errorMessage(cause) });
      }
    }, 400);
    return () => { active = false; window.clearTimeout(timer); };
  }, [linkQuery]);

  const productModeNote =
    pageType === "product"
      ? productMode === "in_stock"
        ? "Định hướng trang sản phẩm: Danh mục hàng có sẵn — ưu tiên bảng kích thước & giá tham khảo có sẵn, phân loại, hướng dẫn chọn mua; gộp gọn kiến thức kỹ thuật, không viết lan man sang dịch vụ sản xuất theo yêu cầu."
        : "Định hướng trang sản phẩm: Dịch vụ sản xuất / gia công theo yêu cầu — tập trung phạm vi gia công, thông số cần chốt, quy trình làm mẫu, các yếu tố ảnh hưởng báo giá và cách gửi yêu cầu."
      : "";
  const effectiveNotes = [productModeNote, notes.trim()].filter(Boolean).join("\n\n");

  const form: ArticleForm = {
    focusKeyword,
    secondaryKeywords: parseLines(secondaryText),
    questions: parseLines(questionsText),
    groupId: currentGroup,
    intents,
    intentLayout,
    pageType,
    sourceUrl,
    researchMode,
    notes: effectiveNotes,
    facts,
    competitorRunId: null,
    style,
  };
  /** What is set behind "Nâng cao", so it can stay closed. */
  const advanced = [
    TONES[style.tone],
    INTENT[intents[0]],
    secondaryText.trim() && `${parseLines(secondaryText).length} từ khóa phụ`,
    questionsText.trim() && `${parseLines(questionsText).length} câu hỏi`,
    notes.trim() && "có ghi chú",
  ].filter(Boolean).join(" · ");
  const prepared = prepareArticle(form, groups.data?.map((group) => group.id));

  function saveFormDraft() {
    const draftToSave: SavedFormDraft = {
      focusKeyword, secondaryText, intents, notes, groupId: currentGroup, intentLayout, pageType, sourceUrl, researchMode, questionsText, facts,
    };
    try {
      window.sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draftToSave));
    } catch {
      // Ignore storage errors
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitLock.current || busy) return;
    writeDirectly.current = askedDirect.current;
    askedDirect.current = false;
    if (linkQuery && excluded.length && (!currentPlan || currentPlan.error)) {
      setError("Chờ tải xong danh sách liên kết hoặc tắt chọn liên kết để tạo bài.");
      return;
    }
    if (!prepared.ok) {
      if (prepared.field === "sourceUrl") setSourceError(prepared.message);
      setError(prepared.message);
      return;
    }

    // Asked before any work starts, or the reading would stop halfway for a password.
    for (const flow of readsTop ? (["writing", "competitors"] as const) : (["writing"] as const)) {
      if (await openMyClaude(flow)) continue;
      setError(lockedMessage(flow));
      return;
    }
    submitLock.current = true;
    setBusy(true);
    setChecking(true);
    setError(null);
    try {
      if (!(await confirmProduct(prepared.data.focusKeyword, prepared.data.secondaryKeywords))) return;
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause));
      return;
    } finally {
      submitLock.current = false;
      if (mounted.current) {
        setBusy(false);
        setChecking(false);
      }
    }
    if (!mounted.current) return;

    let competitorRunId: number | null = null;
    let { secondaryKeywords } = prepared.data;
    let { targetWords } = prepared.data.style;
    if (readsTop) {
      const keyword = prepared.data.focusKeyword;
      submitLock.current = true;
      setBusy(true);
      setReading("Đang tìm các bài đứng top Google");
      try {
        const known = readAgain ? null
          : pastReading?.keyword === keyword ? pastReading.found : await findPastReading(keyword);
        competitorRunId = known?.runId ?? await readTopPages(keyword, setReading, () => mounted.current);
        if (competitorRunId) {
          // Pressing the button again uses this reading.
          if (!known) setPastReading({ keyword, found: { runId: competitorRunId, readAt: new Date().toISOString() } });
          setReadAgain(false);
          setReading("Đang lấy từ khóa phụ và độ dài từ bài top");
          const plan = await planFromReading(competitorRunId, keyword, prepared.data.secondaryKeywords);
          secondaryKeywords = plan.secondary;
          if (followsTop) targetWords = plan.words;
        }
      } catch (cause) {
        if (mounted.current) setError(errorMessage(cause));
        return;
      } finally {
        submitLock.current = false;
        if (mounted.current) {
          setBusy(false);
          setReading(null);
        }
      }
      if (!mounted.current) return;
    }
    const article = { ...prepared.data, competitorRunId, secondaryKeywords, style: { ...prepared.data.style, targetWords } };

    if (many) {
      submitLock.current = true;
      setBusy(true);
      setError(null);
      try {
        const made = await callBe(ArticleSeriesResultSchema, "writing/articles/series", jsonBody("POST", {
          article: { ...article, ideaLinkUrls: currentPlan?.error ? undefined : selectedLinks },
          count,
        }));
        saveFormDraft();
        if (mounted.current) setSeries(made);
      } catch (cause) {
        if (mounted.current) setError(errorMessage(cause));
      } finally {
        submitLock.current = false;
        if (mounted.current) setBusy(false);
      }
      return;
    }

    if (claudeModel && writeDirectly.current) {
      // The shared AI may have been chosen in the password dialog.
      const model = myClaude.get();
      if (model) {
        saveFormDraft();
        onClaude({ article, model });
        return;
      }
    }

    submitLock.current = true;
    setBusy(true);
    setError(null);
    try {
      const detail = await callBe(ArticleDetailSchema, "writing/articles", jsonBody("POST", {
        ...article,
        ideaLinkUrls: currentPlan?.error ? undefined : selectedLinks,
      }));
      saveFormDraft();
      if (!mounted.current) return;
      if (detail.similarTitles.length > 0) {
        setCreated(detail);
        return;
      }
      router.push(`/writing/${detail.id}?from=new&autostart=${writeDirectly.current ? "draft" : "outline"}`);
    } catch (cause) {
      if (mounted.current) setError(errorMessage(cause));
      submitLock.current = false;
      setBusy(false);
    }
  }

  async function previewSource() {
    const url = sourceUrl.trim();
    if (previewBusy || submitLock.current) return;
    if (!isHttpUrl(url)) { setSourceError("Hãy nhập một link http:// hoặc https:// hợp lệ."); return; }
    const requestId = ++previewRequest.current;
    const sentKeywordRevision = topicRevision.current;
    setPreviewBusy(true);
    setSourceError(null);
    setSourcePreview(null);
    try {
      const preview = await callBe(RewritePreviewSchema, "writing/articles/rewrite/preview", jsonBody("POST", { url }));
      if (!mounted.current || !canApplyPreview(requestId, previewRequest.current, url, sourceUrl, pageType)) return;
      setSourcePreview({ url, data: preview });
      if (topicRevision.current === sentKeywordRevision && !submitLock.current) {
        setFields((current) => current.focusKeyword.trim() ? current
          : fillUntouched(current, { focusKeyword: preview.suggestedKeyword }, dirty.current));
      }
    } catch (cause) {
      if (mounted.current && canApplyPreview(requestId, previewRequest.current, url, sourceUrl, pageType)) setSourceError(`${errorMessage(cause)} Thử lại.`);
    } finally {
      if (mounted.current && requestId === previewRequest.current) setPreviewBusy(false);
    }
  }

  function changePageType(type: PageType) {
    setPageType(type);
    previewRequest.current += 1;
    setPreviewBusy(false);
    setSourcePreview(null);
    setSourceError(null);
    if (!dirty.current.has("intents")) {
      if (type === "product") {
        setFields((current) => ({ ...current, intents: ["commercial", "transactional"] }));
      } else if (type === "blog") {
        setFields((current) => ({ ...current, intents: ["informational"] }));
      }
    }
  }

  if (series) return <SeriesStarted keyword={focusKeyword.trim()} series={series} />;

  if (created) {
    return (
      <Card title="Cảnh báo bài viết tương tự">
        <p className="text-sm text-warn">
          Website đã có {created.similarTitles.length} bài viết với tiêu đề gần giống từ khóa &ldquo;{created.focusKeyword}&rdquo;:
        </p>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {created.similarTitles.map((item) => (
            <li key={item.url}>
              <a href={item.url} target="_blank" rel="noreferrer" className="text-accent underline">
                {item.title}
              </a>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <button type="button" onClick={() => router.push(`/writing/${created.id}?from=new&autostart=${writeDirectly.current ? "draft" : "outline"}`)} className={primary}>
            Tiếp tục mở bài viết
          </button>
          <Link href="/writing" className={button}>
            Về danh sách bài
          </Link>
        </div>
      </Card>
    );
  }

  const visiblePreview = sourcePreview?.url === sourceUrl.trim() ? sourcePreview.data : null;

  return (
    <form onSubmit={submit} onKeyDown={(event) => {
      if (event.key !== "Enter" || (!event.ctrlKey && !event.metaKey) || event.nativeEvent.isComposing) return;
      event.preventDefault();
      if (!submitLock.current && !event.repeat) event.currentTarget.requestSubmit();
    }} onInvalidCapture={(event) => {
      if (!(event.target instanceof HTMLElement)) return;
      let details = event.target.closest("details");
      while (details) {
        details.open = true;
        details = details.parentElement?.closest("details") ?? null;
      }
    }} className="card writing-new flex w-full flex-col gap-5">
      <SlidingTabs as="links" className="w-full sm:max-w-md" label="Kiểu bài" value={pageType} onChange={changePageType}
        tabs={ARTICLE_TYPES.map(({ value, label }) => ({ id: value, label }))} />

      {/* 1. Từ khóa chính */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <label htmlFor="new-article-keyword" className="font-semibold">
            Từ khóa chính <span className="text-danger">*</span>
          </label>
          <div className="flex items-center gap-3 text-xs">
            <Link href="/research" className="link">Chọn từ nghiên cứu</Link>
            <button type="button" className="link" disabled={busy} onClick={onReset}>Làm mới</button>
          </div>
        </div>
        <span className="relative">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            id="new-article-keyword"
            type="text"
            value={focusKeyword}
            onChange={(e) => edit("focusKeyword", e.target.value)}
            placeholder="Ví dụ: thùng carton chuyển nhà, hộp giấy cắt CNC…"
            className={`${field} w-full min-w-0 !py-2.5 !pl-10 text-base`}
            required
          />
        </span>
      </div>

      {loadingCluster && <ArticleWait step="Đang lấy từ khóa từ cụm" />}
      {clusterError && <Problem message={clusterError} retry={() => {
        setClusterError(null);
        setClusterAttempt((attempt) => attempt + 1);
      }} />}

      {/* 2. Các ô luôn cần xem, phần còn lại có sẵn giá trị trong Nâng cao */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Độ dài bài</span>
          <select
            className={field}
            value={followsTop ? "top" : style.targetWords}
            onChange={(e) => {
              setTopLength(e.target.value === "top");
              if (e.target.value !== "top") onStyleChange({ ...style, targetWords: Number(e.target.value) });
            }}
          >
            {readsTop && <option value="top">Theo bài top</option>}
            <option value={800}>Khoảng 800 từ</option>
            <option value={1200}>Khoảng 1.200 từ</option>
            <option value={1500}>Khoảng 1.500 từ</option>
            <option value={2000}>Khoảng 2.000 từ</option>
          </select>
        </label>

        <ModelPicker
          kind="planning"
          disabled={busy}
          label={readsTop ? "AI viết bài" : "Model AI"}
        />

        {readsTop && <ModelPicker flow="competitors" disabled={busy} label="AI đọc bài top" />}
      </div>

      {pageType !== "rewrite" && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={readTop} disabled={busy} onChange={(e) => setReadTop(e.target.checked)} />
          <span>
            <span className="font-medium">Đọc bài top và nguồn nước ngoài trước khi lập dàn ý</span>
            <span className="block text-xs text-muted">Thêm khoảng 2 đến 8 phút tùy AI, và 3 đến 5 lượt tra Google cho mỗi từ khóa. Giữ trang này mở tới khi xong.</span>
          </span>
        </label>
      )}
      {readsTop && past && (
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={!readAgain} disabled={busy} onChange={(e) => setReadAgain(!e.target.checked)} />
          <span>
            <span className="font-medium">Dùng lại kết quả đã đọc ngày {new Date(past.readAt).toLocaleDateString("vi-VN")}</span>
            <span className="block text-xs text-muted">Không phải chờ và không tốn lượt tra Google. Bỏ chọn nếu muốn đọc lại từ đầu.</span>
          </span>
        </label>
      )}

      {pageType === "product" && (
        <SlidingTabs as="links" className="w-full sm:max-w-md" label="Hàng của trang sản phẩm" value={productMode} onChange={setProductMode}
          tabs={[{ id: "in_stock", label: "Hàng có sẵn" }, { id: "custom", label: "Sản xuất theo yêu cầu" }]} />
      )}

      {pageType === "rewrite" && (
        <section className="grid gap-2 rounded-xl border border-line bg-raised/40 p-3.5">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
              <span className="font-medium">Link bài cần viết lại <span className="text-danger">*</span></span>
              <input type="url" value={sourceUrl} onChange={(e) => {
                previewRequest.current += 1;
                setSourceUrl(e.target.value);
                setSourceError(null);
                setSourcePreview(null);
                setPreviewBusy(false);
              }} placeholder="https://hupuna.com/..." className={field} required />
            </label>
            <button type="button" className={button} disabled={previewBusy || busy} onClick={() => void previewSource()}>Đọc link</button>
          </div>
          {sourceError && <span className="text-xs text-danger">{sourceError}</span>}
          {previewBusy && <ArticleWait step="Đang đọc bài nguồn" />}
          {visiblePreview && <div className="grid gap-1 rounded-md bg-surface p-2.5 text-sm">
            <strong>{visiblePreview.title}</strong>
            <span className="text-xs text-muted">{visiblePreview.wordCount.toLocaleString("vi-VN")} từ · Đọc ngày {new Date(visiblePreview.fetchedAt).toLocaleDateString("vi-VN")}</span>
            <details><summary className="cursor-pointer text-xs text-accent">Xem heading ({visiblePreview.headings.length})</summary><ul className="list-disc pl-5 text-xs">{visiblePreview.headings.map((heading, i) => <li key={`${heading.text}-${i}`} className={heading.level === 3 ? "ml-4" : undefined}>{heading.text}</li>)}</ul></details>
          </div>}
        </section>
      )}

      {!researchMode && (
        <label className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Thông tin riêng Hupuna cho bài này</span>
          <textarea
            rows={3}
            value={facts}
            onChange={(e) => setFacts(e.target.value)}
            placeholder="Giá, quy cách, thời gian giao, chính sách, đơn hàng thực tế…"
            className={field}
          />
          <span className="text-xs text-muted">Nên điền, vì đây là phần bài của đối thủ không có. Để trống thì bài chỉ có kiến thức chung.</span>
        </label>
      )}

      <details className="review-more border-t border-line pt-2">
        <summary>Nâng cao<span>{advanced}</span></summary>
        <div className="flex flex-col gap-5 pt-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <ToneField value={style.tone} onChange={(tone) => onStyleChange({ ...style, tone })} />

            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Số bài</span>
              <select
                className={field}
                value={pageType === "rewrite" ? 1 : count}
                disabled={busy || pageType === "rewrite"}
                onChange={(e) => setCount(Number(e.target.value))}
              >
                <option value={1}>1 bài</option>
                <option value={2}>2 bài khác góc</option>
                <option value={3}>3 bài khác góc</option>
                <option value={4}>4 bài khác góc</option>
              </select>
            </label>

            {pageType !== "rewrite" && (
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Nhóm sản phẩm</span>
                <select value={currentGroup ?? ""} onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : null)} className={field}>
                  <option value="">Không chọn</option>
                  {groups.data?.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
                </select>
                {groups.error && <Problem message={groups.error} retry={groups.reload} />}
              </label>
            )}
          </div>
          {/* 3. Mục đích tìm kiếm */}
          <div className="flex flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">
                Mục đích tìm kiếm <span className="text-xs font-normal text-muted">(chọn 1–{MAX_INTENTS}, mục đầu là chính)</span>
              </span>
              {intents.length > 1 && (
                <div className="flex items-center gap-3 text-xs text-muted">
                  <label className="flex cursor-pointer items-center gap-1">
                    <input type="radio" name="new-intent-layout" checked={intentLayout === "blocks"} onChange={() => setIntentLayout("blocks")} />
                    Chia khối
                  </label>
                  <label className="flex cursor-pointer items-center gap-1">
                    <input type="radio" name="new-intent-layout" checked={intentLayout === "mixed"} onChange={() => setIntentLayout("mixed")} />
                    Trộn đều
                  </label>
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(INTENT) as Intent[]).map((key) => {
                const idx = intents.indexOf(key);
                const ticked = idx >= 0;
                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={ticked}
                    disabled={!ticked && intents.length >= MAX_INTENTS}
                    onClick={() => edit("intents", toggleIntent(intents, key))}
                    className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
                      ticked
                        ? "border-accent bg-accent/8 text-accent"
                        : "border-line bg-surface text-muted hover:border-accent/50 hover:text-text"
                    }`}
                  >
                    {INTENT[key]}
                    {idx === 0 ? " (chính)" : ""}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Từ khóa phụ & Ghi chú cho AI */}
          <div className="grid gap-3.5 md:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">
                Từ khóa phụ <span className="text-xs font-normal text-muted">(mỗi dòng 1 từ{readsTop ? ", tool tự thêm từ bài top" : ""})</span>
              </span>
              <textarea
                rows={3}
                value={secondaryText}
                onChange={(e) => edit("secondaryText", e.target.value)}
                placeholder="thùng carton dọn nhà&#10;mua thùng carton chuyển nhà"
                className={field}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">
                Ghi chú cho AI <span className="text-xs font-normal text-muted">(tùy chọn)</span>
              </span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => edit("notes", e.target.value)}
                placeholder="Ví dụ: tập trung tư vấn thông số trước khi đặt xưởng, tránh bán hàng lộ liễu…"
                className={field}
              />
            </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Câu hỏi thường gặp (mỗi dòng 1 câu)</span>
                <textarea
                  rows={3}
                  value={questionsText}
                  onChange={(e) => setQuestionsText(e.target.value)}
                  placeholder="Chuyển nhà nên dùng thùng carton mấy lớp?"
                  className={field}
                />
              </label>
          </div>
        </div>
      </details>

      {busy && <ArticleWait step={reading ? reading : checking ? "AI đang xem lại đã hiểu đúng sản phẩm chưa…" : "Đang tạo bài…"} />}
      {error && <Problem message={error} />}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <span className="text-sm text-muted">
          {many ? `AI viết trọn ${count} bài, mỗi bài một góc.` : claudeModel ? "Claude lập dàn ý để bạn xem, sửa và duyệt rồi mới viết." : "AI lập dàn ý để bạn xem, sửa và duyệt rồi mới viết."}
        </span>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
        {/* Not a submit button: pressing Enter in a field uses the first one of the form. */}
        {!many && (
          <button type="button" className="text-link disabled:opacity-50" disabled={busy}
            onClick={(event) => {
              askedDirect.current = true;
              event.currentTarget.form?.requestSubmit();
              // A field left empty stops the form before submit() clears it.
              askedDirect.current = false;
            }}>Viết luôn, bỏ qua duyệt dàn ý</button>
        )}
        <button
          type="submit"
          aria-keyshortcuts="Control+Enter Meta+Enter"
          disabled={busy}
          className={`${primary} btn-lg`}
        >
          {busy && <Spinner />}
          {reading ? "Đang đọc bài top…" : checking ? "Đang xem sản phẩm…" : busy ? (many ? "AI đang chọn góc viết…" : "Đang tạo bài…") : many ? `Viết ${count} bài khác góc` : "Lập dàn ý"}
        </button>
        </div>
      </div>
    </form>
  );
}

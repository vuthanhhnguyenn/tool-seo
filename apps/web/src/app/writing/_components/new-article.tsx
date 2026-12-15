"use client";

import {
  ClusterHandoffSchema,
  ProductGroupSchema,
  TopicSnapshotTargetSchema,
  RewritePreviewSchema,
  WritingStyleSchema,
  type Intent,
  type IntentLayout,
  type RewritePreview,
  type WritingStyle,
  MAX_INTENTS,
} from "@seo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, field, Problem, primary, Spinner } from "../../_components/ui";
import { INTENT } from "../../research/_components/labels";
import { parseWritingQuery, MAX_SECONDARY } from "../../research/[id]/_utils/pick-plan";
import { canApplyAutofill, canApplyPreview, fillUntouched, prepareArticle, type ArticleForm } from "../_utils/article-form";
import { toggleIntent } from "../_utils/intent-pick";
import { ARTICLE_TYPES, ArticleDetailSchema, isHttpUrl, type ArticleDetail, type PageType } from "../_utils/article-contract";
import { ArticleWait } from "./article-wait";
import { ResearchModeField } from "./research-mode-field";
import { StyleFields, ToneField } from "./style-fields";

const Groups = ProductGroupSchema.array();

function parseLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const STYLE_KEY = "writing:last-style";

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

  function changeStyle(next: WritingStyle) {
    setStyle(next);
    if (WritingStyleSchema.safeParse(next).success) {
      try { localStorage.setItem(STYLE_KEY, JSON.stringify(next)); } catch { /* Storage may be disabled. */ }
    }
  }

  return (
    <ArticleFormView
      key={JSON.stringify([query, resetCount])}
      query={resetCount ? "" : query}
      style={style}
      onStyleChange={changeStyle}
      onReset={() => setReset({ query, count: resetCount + 1 })}
    />
  );
}

function ArticleFormView({ query, style, onStyleChange, onReset }: {
  query: string;
  style: WritingStyle;
  onStyleChange: (next: WritingStyle) => void;
  onReset: () => void;
}) {
  const groups = useLoad(Groups, "catalog/groups");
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
    intents: prefill.intents.length > 0 ? prefill.intents : ["commercial"],
    notes: "",
  });
  const { focusKeyword, secondaryText, intents, notes } = fields;
  const dirty = useRef(new Set<keyof typeof fields>());
  const submitLock = useRef(false);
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
  const currentGroup = groupId !== null
    ? (groupStillExists ? groupId : null)
    : prefill.groupId === null && clusterId === null
      ? groups.data?.[0]?.id ?? null
      : null;
  const [intentLayout, setIntentLayout] = useState<IntentLayout>("blocks");
  const [pageType, setPageType] = useState<PageType>("blog");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourcePreview, setSourcePreview] = useState<{ url: string; data: RewritePreview } | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [researchMode, setResearchMode] = useState(false);
  const [questionsText, setQuestionsText] = useState("");
  const [facts, setFacts] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ArticleDetail | null>(null);
  const previewRequest = useRef(0);

  const linkQuery = style.addLinks && focusKeyword.trim() ? JSON.stringify({
    focusKeyword: focusKeyword.trim(),
    secondaryKeywords: parseLines(secondaryText),
    sourceUrl: pageType === "rewrite" ? sourceUrl.trim() : null,
  }) : "";
  const [excludedLinks, setExcludedLinks] = useState<{ focus: string; urls: string[] }>({ focus: "", urls: [] });
  const excluded = excludedLinks.focus === focusKeyword.trim() ? excludedLinks.urls : [];
  const [linkPlan, setLinkPlan] = useState<{
    query: string;
    targets: Array<ReturnType<typeof TopicSnapshotTargetSchema.parse>>;
    error?: string;
  }>();
  const currentPlan = linkQuery && linkPlan?.query === linkQuery ? linkPlan : undefined;
  const selectedLinks = currentPlan?.targets.map(target => target.url).filter(url => !excluded.includes(url));
  const [linkAttempt, setLinkAttempt] = useState(0);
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
  }, [linkQuery, linkAttempt]);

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
    notes,
    facts,
    competitorRunId: null,
    style,
  };
  const prepared = prepareArticle(form, groups.data?.map((group) => group.id) ?? []);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (submitLock.current || busy) return;
    if (linkQuery && excluded.length && (!currentPlan || currentPlan.error)) {
      setError("Chờ tải xong danh sách liên kết hoặc tắt chọn liên kết để tạo bài.");
      return;
    }
    if (!prepared.ok) {
      if (prepared.field === "sourceUrl") setSourceError(prepared.message);
      setError(prepared.message);
      return;
    }

    submitLock.current = true;
    setBusy(true);
    setError(null);
    try {
      const detail = await callBe(ArticleDetailSchema, "writing/articles", jsonBody("POST", {
        ...prepared.data,
        ideaLinkUrls: currentPlan?.error ? undefined : selectedLinks,
      }));
      if (!mounted.current) return;
      if (detail.similarTitles.length > 0) {
        setCreated(detail);
        return;
      }
      router.push(`/writing/${detail.id}`);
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
  }

  if (created) {
    return (
      <Card title="Cảnh báo bài viết tương tự">
        <p className="text-sm text-orange">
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
          <button type="button" onClick={() => router.push(`/writing/${created.id}`)} className={primary}>
            Tiếp tục mở bài viết
          </button>
          <Link href="/writing" className={button}>
            Về danh sách bài
          </Link>
        </div>
      </Card>
    );
  }

  const submitted = prepared.ok ? prepared.data : null;
  const tipSummary = submitted
    ? `${submitted.secondaryKeywords.length} từ phụ · ${submitted.questions.length} câu hỏi${submitted.notes.trim() ? " · Có ghi chú" : ""}`
    : `${parseLines(secondaryText).length} từ phụ · ${parseLines(questionsText).length} câu hỏi${notes.trim() ? " · Có ghi chú" : ""}`;
  const styleSummary = `${style.targetWords} từ · ${style.h2Count === null ? "H2 tự động" : `${style.h2Count} H2`} · ${style.allowH3 ? "có H3" : "không H3"}`;
  const visiblePreview = sourcePreview?.url === sourceUrl.trim() ? sourcePreview.data : null;
  const selectedGroupMissing = groupId !== null && groups.data && !groups.data.some((group) => group.id === groupId);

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
    }} className="card writing-new grid w-full gap-5">
      <label className="grid gap-1.5 font-medium">
        Từ khóa chính
        <span className="relative">
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute top-4 left-4 size-6 text-muted">
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            type="text"
            value={focusKeyword}
            onChange={(e) => edit("focusKeyword", e.target.value)}
            placeholder="Ví dụ: thùng carton chuyển nhà"
            className="field writing-keyword w-full min-w-0"
            required
          />
        </span>
      </label>

      <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <ToneField value={style.tone} onChange={(tone) => onStyleChange({ ...style, tone })} />
        <button type="submit" aria-keyshortcuts="Control+Enter Meta+Enter" disabled={busy || (!researchMode && pageType !== "rewrite" && !groups.data?.length)} className={`${primary} min-h-[40px] justify-self-start`}>
          {busy && <Spinner />}
          {busy ? "Đang tạo…" : "Tạo bài"}
        </button>
      </div>
      <div className="grid gap-1 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={style.addLinks} onChange={(e) => onStyleChange({ ...style, addLinks: e.target.checked })} />
          <span>Chọn liên kết trước khi lập dàn ý</span>
        </label>
        {linkQuery && !currentPlan && <p role="status" className="text-xs text-muted">Đang tìm trang liên quan…</p>}
        {currentPlan && (
          <div className="grid gap-2 pl-5">
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
              <span>{currentPlan.error ? "Chưa tải được liên kết." : currentPlan.targets.length
                ? `Đã chọn ${selectedLinks?.length} trang. AI sẽ bố trí ý dẫn vào H2 hoặc H3 phù hợp.`
                : "Chưa tìm thấy trang liên quan."}</span>
              <button type="button" className="link" disabled={busy} onClick={() => setLinkAttempt(n => n + 1)}>Tải lại</button>
            </div>
            {currentPlan.targets.map(target => (
              <div key={target.url} className="flex items-start gap-2">
                <label className="flex min-w-0 items-start gap-2">
                  <input type="checkbox" className="mt-1" disabled={busy}
                    checked={!excluded.includes(target.url)}
                    onChange={event => setExcludedLinks({
                      focus: focusKeyword.trim(),
                      urls: event.target.checked ? excluded.filter(url => url !== target.url)
                        : [...excluded, target.url],
                    })} />
                  <span className="break-words">{target.title}
                    <span className="block break-all text-xs text-muted">{target.url}</span>
                  </span>
                </label>
                <a href={target.url} className="link shrink-0 text-xs" target="_blank" rel="noreferrer">Xem trang</a>
              </div>
            ))}
          </div>
        )}
      </div>
      {busy && <ArticleWait step="Đang tạo bài" />}
      {error && <Problem message={error} />}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <Link href="/research" className="link">Chọn từ khóa từ nghiên cứu</Link>
        <button type="button" className="link" disabled={busy} onClick={onReset}>Bắt đầu chủ đề khác</button>
      </div>
      {loadingCluster && <ArticleWait step="Đang lấy từ khóa từ cụm" />}
      {clusterError && <Problem message={clusterError} retry={() => {
        setClusterError(null);
        setClusterAttempt((attempt) => attempt + 1);
      }} />}

      <fieldset>
        <legend className="mb-2 font-medium">Kiểu bài</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {ARTICLE_TYPES.map((type) => (
            <label key={type.value} className="flex min-h-10 cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-accent has-checked:bg-raised">
              <input type="radio" name="page-type" value={type.value} checked={pageType === type.value} onChange={() => changePageType(type.value)} />
              <span><span className="font-medium">{type.label}</span>{"description" in type && <span className="mt-0.5 block text-xs font-normal text-muted">{type.description}</span>}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {!researchMode && pageType !== "rewrite" && (
        <div className="grid gap-1 text-sm">
          <label className="flex flex-col gap-1">
            <span className="font-medium">Nhóm sản phẩm <span className="text-danger">*</span></span>
            <select value={currentGroup ?? ""} onChange={(e) => setGroupId(e.target.value ? Number(e.target.value) : null)} className={field} required>
              {currentGroup === null && <option value="">Chọn nhóm sản phẩm…</option>}
              {groups.data?.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </label>
          {selectedGroupMissing && <span role="alert" className="text-danger">Nhóm sản phẩm đã chọn không còn tồn tại. Hãy chọn lại nhóm.</span>}
          {!groups.data && !groups.error && <span role="status" className="text-muted">Đang tải nhóm sản phẩm…</span>}
          {groups.error && <Problem message={groups.error} retry={groups.reload} />}
          {groups.data?.length === 0 && <span className="text-muted">Chưa có nhóm sản phẩm. Hãy đồng bộ tại <Link href="/data" className="link">Website</Link>.</span>}
        </div>
      )}

      {pageType === "rewrite" && (
        <section className="grid gap-2 rounded-lg border border-line p-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Link bài cần viết lại</span>
            <input type="url" value={sourceUrl} onChange={(e) => {
              previewRequest.current += 1;
              setSourceUrl(e.target.value);
              setSourceError(null);
              setSourcePreview(null);
              setPreviewBusy(false);
            }} placeholder="https://hupuna.com/..." className={field} required />
            {sourceError && <span className="text-danger">{sourceError}</span>}
          </label>
          <button type="button" className={`${button} justify-self-start`} disabled={previewBusy || busy} onClick={() => void previewSource()}>Đọc link</button>
          {previewBusy && <ArticleWait step="Đang đọc bài nguồn" />}
          {visiblePreview && <div className="grid gap-1 rounded-md bg-raised p-2 text-sm">
            <strong>{visiblePreview.title}</strong><span>{visiblePreview.wordCount.toLocaleString("vi-VN")} từ · Đọc ngày {new Date(visiblePreview.fetchedAt).toLocaleDateString("vi-VN")}</span>
            <details><summary className="cursor-pointer text-accent">Xem heading ({visiblePreview.headings.length})</summary><ul className="list-disc pl-5">{visiblePreview.headings.map((heading, i) => <li key={`${heading.text}-${i}`} className={heading.level === 3 ? "ml-4" : undefined}>{heading.text}</li>)}</ul></details>
          </div>}
          {!visiblePreview && <p className="text-xs text-muted">Xem trước nội dung để quyết định có dùng làm nguồn hay không.</p>}
        </section>
      )}

      <ResearchModeField checked={researchMode} onChange={setResearchMode} />

      <details>
        <summary className="cursor-pointer py-2 font-semibold">Tùy chỉnh thêm</summary>
        <div className="mt-2 grid gap-2">
          <fieldset className="grid gap-1 rounded-lg border border-line p-3">
            <legend className="px-1 font-medium">Mục đích tìm kiếm</legend>
            <span className="text-xs text-muted">Chọn từ 1 đến {MAX_INTENTS}; mục đầu tiên là mục đích chính.</span>
            {(Object.keys(INTENT) as Intent[]).map((key) => {
              const ticked = intents.includes(key);
              return (
                <label key={key} className="flex min-h-10 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={ticked}
                    disabled={!ticked && intents.length >= MAX_INTENTS}
                    onChange={() => edit("intents", toggleIntent(intents, key))}
                  />
                  <span>{INTENT[key]}</span>
                  {ticked && <span className="badge">{intents[0] === key ? "chính" : `phụ ${intents.indexOf(key)}`}</span>}
                </label>
              );
            })}
            {intents.length > 1 && (
              <label className="mt-1 flex flex-col gap-1 text-sm">
                <span className="font-medium">Bố cục bài</span>
                <select value={intentLayout} onChange={(e) => setIntentLayout(e.target.value as IntentLayout)} className={field}>
                  <option value="blocks">Chia khối theo mục đích (mỗi mục đích một nhóm mục)</option>
                  <option value="mixed">Trộn đều (các ý đan xen trong từng mục)</option>
                </select>
              </label>
            )}
          </fieldset>

          <Option title="Gợi ý cho AI" summary={tipSummary}>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Từ khóa phụ (mỗi dòng một từ)</span>
                <textarea
                  rows={4}
                  value={secondaryText}
                  onChange={(e) => edit("secondaryText", e.target.value)}
                  placeholder="thùng carton dọn nhà&#10;mua thùng carton chuyển nhà"
                  className={field}
                />
              </label>

              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Câu hỏi thường gặp (PAA, mỗi dòng một câu)</span>
                <textarea
                  rows={4}
                  value={questionsText}
                  onChange={(e) => setQuestionsText(e.target.value)}
                  placeholder="Chuyển nhà nên dùng thùng carton mấy lớp?"
                  className={field}
                />
              </label>

              <label className="flex flex-col gap-1 text-sm md:col-span-2">
                <span className="font-medium">Ghi chú thêm</span>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => edit("notes", e.target.value)}
                  placeholder="Yêu cầu riêng cho dàn ý hoặc bài viết (nếu có)"
                  className={field}
                />
              </label>
            </div>
          </Option>
          {!researchMode && (
            <Option title="Thông tin của Hupuna cho bài này" summary={facts.trim() ? "Đã nhập thông tin" : "Chưa thêm thông tin"}>
              <label className="flex flex-col gap-1 text-sm md:col-span-2">
                <span className="font-medium">Thông tin của Hupuna cho bài này</span>
                <textarea
                  rows={3}
                  value={facts}
                  onChange={(e) => setFacts(e.target.value)}
                  placeholder="Giá, chính sách, ưu điểm riêng mà bài được nói. Đây là nguồn duy nhất cho giá và cam kết; bỏ trống thì AI ghi [CẦN BỔ SUNG: …]."
                  className={field}
                />
                <span className="text-muted">Tối đa 2.000 ký tự. Sửa lại được ở tab Dàn ý.</span>
              </label>
            </Option>
          )}
          <Option title="Độ dài và phong cách" summary={styleSummary}>
            <StyleFields value={style} onChange={onStyleChange} showTone={false} />
          </Option>
        </div>
      </details>
    </form>
  );
}

function Option({ title, summary, children }: { title: string; summary: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-lg border bg-surface px-3">
      <summary className="cursor-pointer py-2.5 font-medium">
        {title}
        <span className="ml-2 text-xs font-normal text-muted group-open:hidden">{summary}</span>
      </summary>
      <div className="pb-3">{children}</div>
    </details>
  );
}

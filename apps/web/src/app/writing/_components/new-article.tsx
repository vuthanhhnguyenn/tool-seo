"use client";

import {
  ProductGroupSchema,
  WritingStyleSchema,
  type Intent,
  type IntentLayout,
  MAX_INTENTS,
} from "@seo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, field, Problem, primary, Spinner } from "../../_components/ui";
import { INTENT, INTENT_SHORT } from "../../research/_components/labels";
import { parseWritingQuery } from "../../research/[id]/_utils/pick-plan";
import { toggleIntent } from "../_utils/intent-pick";
import { ARTICLE_TYPES, ArticleDetailSchema, isHttpUrl, parseArticleCreate, type ArticleDetail, type PageType, type SourceSnapshot } from "../_utils/article-contract";
import { ResearchModeField } from "./research-mode-field";
import { StyleFields, TONES } from "./style-fields";

const Groups = ProductGroupSchema.array();

function parseLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function NewArticle() {
  const groups = useLoad(Groups, "catalog/groups");
  const router = useRouter();
  // Words picked in keyword research arrive in the URL; a broken URL just leaves the form empty.
  const params = useSearchParams();
  const [prefill] = useState(() => parseWritingQuery(new URLSearchParams(params.toString())));
  const [focusKeyword, setFocusKeyword] = useState(prefill.focus);
  const [groupId, setGroupId] = useState<number | null>(prefill.groupId);
  const knownGroup = groupId !== null && (groups.data?.some((g) => g.id === groupId) ?? true);
  const currentGroup = (knownGroup ? groupId : null) ?? groups.data?.[0]?.id ?? null;
  const [intents, setIntents] = useState<Intent[]>(prefill.intents.length > 0 ? prefill.intents : ["commercial"]);
  const [intentLayout, setIntentLayout] = useState<IntentLayout>("blocks");
  const [pageType, setPageType] = useState<PageType>("blog");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceError, setSourceError] = useState<string | null>(null);
  const [sourcePreview, setSourcePreview] = useState<(SourceSnapshot & { suggestedKeyword: string }) | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [researchMode, setResearchMode] = useState(false);
  const [secondaryText, setSecondaryText] = useState(prefill.secondary.join("\n"));
  const [questionsText, setQuestionsText] = useState("");
  const [notes, setNotes] = useState("");
  const [facts, setFacts] = useState("");
  const [style, setStyle] = useState(() => WritingStyleSchema.parse({}));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<ArticleDetail | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pageType === "rewrite" && !isHttpUrl(sourceUrl)) {
      setSourceError("Hãy nhập một link http:// hoặc https:// hợp lệ.");
      return;
    }
    if (!researchMode && pageType !== "rewrite" && currentGroup === null) {
      setError("Chưa có nhóm sản phẩm. Hãy đồng bộ website ở trang Website trước.");
      return;
    }
    const parsed = parseArticleCreate({
      focusKeyword,
      secondaryKeywords: parseLines(secondaryText),
      questions: parseLines(questionsText),
      groupId: researchMode || pageType === "rewrite" ? 0 : currentGroup,
      intent: intents[0],
      intents,
      intentLayout,
      pageType,
      sourceUrl: pageType === "rewrite" ? sourceUrl.trim() : null,
      notes,
      facts: researchMode ? "" : facts,
      style,
    }, researchMode);
    if (!parsed.success) {
      setError("Cần nhập từ khóa chính, tối đa 30 từ khóa phụ, 10 câu hỏi, thông tin Hupuna tối đa 2.000 ký tự và độ dài từ 500 đến 3000 từ");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const detail = await callBe(ArticleDetailSchema, "writing/articles", jsonBody("POST", parsed.data));
      if (detail.similarTitles.length > 0) {
        setCreated(detail);
        return;
      }
      router.push(`/writing/${detail.id}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function previewSource() {
    const url = sourceUrl.trim();
    if (!isHttpUrl(url)) { setSourceError("Hãy nhập một link http:// hoặc https:// hợp lệ."); return; }
    setPreviewBusy(true); setSourceError(null);
    try {
      const preview = await callBe({ parse: (value: unknown) => value as SourceSnapshot & { suggestedKeyword: string } }, "writing/articles/rewrite/preview", jsonBody("POST", { url }));
      setSourcePreview(preview);
      if (!focusKeyword.trim()) setFocusKeyword(preview.suggestedKeyword);
    } catch (cause) { setSourcePreview(null); setSourceError(`${errorMessage(cause)} Thử lại.`); }
    finally { setPreviewBusy(false); }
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

  const groupName = groups.data?.find((group) => group.id === currentGroup)?.name;
  const tipCount = parseLines(secondaryText).length + parseLines(questionsText).length + Number(Boolean(notes.trim()));

  return (
    <form onSubmit={submit} className="card writing-new grid w-full max-w-3xl gap-5">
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
            onChange={(e) => setFocusKeyword(e.target.value)}
            placeholder="Ví dụ: thùng carton chuyển nhà"
            className="field writing-keyword w-full"
            required
          />
        </span>
      </label>

      <fieldset>
        <legend className="mb-2 font-medium">Kiểu bài</legend>
        <div className="grid gap-2 sm:grid-cols-3">
          {ARTICLE_TYPES.map((type) => (
            <label key={type.value} className="flex min-h-10 cursor-pointer items-start gap-3 rounded-lg border p-3 has-checked:border-accent has-checked:bg-raised">
              <input type="radio" name="page-type" value={type.value} checked={pageType === type.value} onChange={() => setPageType(type.value)} />
              <span><span className="font-medium">{type.label}</span>{"description" in type && <span className="mt-0.5 block text-xs font-normal text-muted">{type.description}</span>}</span>
            </label>
          ))}
        </div>
      </fieldset>

      {pageType === "rewrite" && (
        <section className="grid gap-2 rounded-lg border border-line p-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Link bài cần viết lại</span>
            <input type="url" value={sourceUrl} onChange={(e) => { setSourceUrl(e.target.value); setSourceError(null); }} placeholder="https://hupuna.com/..." className={field} required />
            {sourceError && <span className="text-danger">{sourceError}</span>}
          </label>
          <button type="button" className={`${button} justify-self-start`} disabled={previewBusy} onClick={() => void previewSource()}>{previewBusy && <Spinner />}Đọc link</button>
          {sourcePreview && <div className="grid gap-1 rounded-md bg-raised p-2 text-sm">
            <strong>{sourcePreview.title}</strong><span>{sourcePreview.wordCount.toLocaleString("vi-VN")} từ · Đọc ngày {new Date(sourcePreview.fetchedAt).toLocaleDateString("vi-VN")}</span>
            <details><summary className="cursor-pointer text-accent">Xem heading ({sourcePreview.headings.length})</summary><ul className="list-disc pl-5">{sourcePreview.headings.map((heading, i) => <li key={`${heading.text}-${i}`} className={heading.level === 3 ? "ml-4" : undefined}>{heading.text}</li>)}</ul></details>
          </div>}
          {!sourcePreview && <p className="text-xs text-muted">Xem trước nội dung để quyết định có dùng làm nguồn hay không.</p>}
        </section>
      )}

      <ResearchModeField checked={researchMode} onChange={setResearchMode} />

      <details>
        <summary className="cursor-pointer py-2 font-semibold">Tùy chỉnh thêm</summary>
        <div className="mt-2 grid gap-2">
          <Option title="Ý định tìm kiếm" summary={intents.map((intent) => INTENT_SHORT[intent]).join(", ")}>
            <fieldset className="flex flex-col gap-1 text-sm">
              <legend className="font-medium">Chọn 1 đến {MAX_INTENTS} ý định</legend>
              {(Object.keys(INTENT) as Intent[]).map((key) => {
                const ticked = intents.includes(key);
                return (
                  <label key={key} className="flex min-h-10 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={ticked}
                      disabled={!ticked && intents.length >= MAX_INTENTS}
                      onChange={() => setIntents((current) => toggleIntent(current, key))}
                    />
                    <span>{INTENT[key]}</span>
                    {ticked && intents.length > 1 && <span className="badge">{intents[0] === key ? "chính" : `phụ ${intents.indexOf(key)}`}</span>}
                  </label>
                );
              })}
              <span className="text-xs text-muted">Ý định tick đầu tiên là ý định chính của bài.</span>
              {intents.length > 1 && (
                <label className="mt-1 flex flex-col gap-1">
                  <span className="font-medium">Bố cục bài</span>
                  <select value={intentLayout} onChange={(e) => setIntentLayout(e.target.value as IntentLayout)} className={field}>
                    <option value="blocks">Chia khối theo intent (mỗi intent một nhóm mục)</option>
                    <option value="mixed">Trộn đều (các ý đan xen trong từng mục)</option>
                  </select>
                </label>
              )}
            </fieldset>
          </Option>
          <Option title="Gợi ý cho AI" summary={tipCount ? `${tipCount} gợi ý` : "Chưa thêm gợi ý"}>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Từ khóa phụ (mỗi dòng một từ)</span>
                <textarea
                  rows={4}
                  value={secondaryText}
                  onChange={(e) => setSecondaryText(e.target.value)}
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
                  onChange={(e) => setNotes(e.target.value)}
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
          <Option title="Độ dài và phong cách" summary={`${style.targetWords} từ · ${TONES[style.tone]}`}>
            <StyleFields value={style} onChange={setStyle} />
          </Option>
          {!researchMode && pageType !== "rewrite" && (
            <Option title="Nhóm sản phẩm" summary={groupName ?? "Chưa chọn nhóm"}>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Nhóm sản phẩm</span>
                <select value={currentGroup ?? ""} onChange={(e) => setGroupId(Number(e.target.value))} className={field}>
                  {!groups.data && <option value="">Đang tải nhóm…</option>}
                  {groups.data?.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </Option>
          )}
        </div>
      </details>

      {!researchMode && pageType !== "rewrite" && groups.error && <Problem message={groups.error} retry={groups.reload} />}
      {!researchMode && pageType !== "rewrite" && groups.data?.length === 0 && <p className="text-muted">Chưa có nhóm sản phẩm. Hãy đồng bộ trên trang <Link href="/data" className="link">Website</Link>.</p>}
      {error && <Problem message={error} />}

      <button type="submit" disabled={busy || (!researchMode && pageType !== "rewrite" && !groups.data?.length)} className={`${primary} justify-self-start`}>
        {(busy || (!researchMode && pageType !== "rewrite" && !groups.data && !groups.error)) && <Spinner />}
        {busy ? "Đang tạo…" : "Tạo bài"}
      </button>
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

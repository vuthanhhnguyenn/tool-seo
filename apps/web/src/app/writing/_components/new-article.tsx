"use client";

import {
  ArticleCreateSchema,
  ArticleDetailSchema,
  ProductGroupSchema,
  WritingStyleSchema,
  type ArticleCreate,
  type ArticleDetail,
  type Intent,
  type IntentLayout,
  MAX_INTENTS,
} from "@seo/shared";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, field, Problem, primary } from "../../_components/ui";
import { INTENT } from "../../research/_components/labels";
import { parseWritingQuery } from "../../research/[id]/_utils/pick-plan";
import { toggleIntent } from "../_utils/intent-pick";
import { StyleFields } from "./style-fields";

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
  const [pageType, setPageType] = useState<ArticleCreate["pageType"]>("blog");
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
    if (currentGroup === null) {
      setError("Chưa có nhóm sản phẩm. Hãy đồng bộ website ở màn Dữ liệu trước.");
      return;
    }
    const parsed = ArticleCreateSchema.safeParse({
      focusKeyword,
      secondaryKeywords: parseLines(secondaryText),
      questions: parseLines(questionsText),
      groupId: currentGroup,
      intent: intents[0],
      intents,
      intentLayout,
      pageType,
      notes,
      facts,
      style,
    });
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

  return (
    <Card title="Tạo bài viết mới">
      {prefill.focus && <p className="text-sm text-muted">Điền sẵn từ nghiên cứu từ khóa. Kiểm tra lại rồi tạo bài.</p>}
      <form onSubmit={submit} className="grid gap-3 md:grid-cols-2">
        <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Từ khóa và kiểu bài</legend>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Từ khóa chính</span>
            <input
              type="text"
              value={focusKeyword}
              onChange={(e) => setFocusKeyword(e.target.value)}
              placeholder="Ví dụ: thùng carton chuyển nhà"
              className={field}
              required
            />
          </label>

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

          <fieldset className="flex flex-col gap-1 text-sm">
            <legend className="font-medium">Ý định tìm kiếm (chọn 1 đến {MAX_INTENTS})</legend>
            {(Object.keys(INTENT) as Intent[]).map((key) => {
              const ticked = intents.includes(key);
              return (
                <label key={key} className="flex items-center gap-2">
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

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Kiểu bài</span>
            <select value={pageType} onChange={(e) => setPageType(e.target.value as ArticleCreate["pageType"])} className={field}>
              <option value="blog">Bài blog</option>
              <option value="product">Trang sản phẩm</option>
              <option value="research">Sản phẩm chưa có dữ liệu (AI tự tìm tài liệu)</option>
            </select>
            {pageType === "research" && <span className="text-xs text-muted">AI sẽ tìm tài liệu trên web rồi viết. Bài không dùng dữ liệu công ty.</span>}
          </label>
        </fieldset>

        <fieldset className="grid gap-3 md:col-span-2 md:grid-cols-2">
          <legend className="mb-2 text-sm font-semibold">Nội dung gợi ý cho AI</legend>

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
        </fieldset>

        <StyleFields value={style} onChange={setStyle} />

        {groups.error && (
          <div className="md:col-span-2">
            <Problem message={groups.error} retry={groups.reload} />
          </div>
        )}

        {error && (
          <div className="md:col-span-2">
            <Problem message={error} />
          </div>
        )}

        <div className="flex items-center gap-3 md:col-span-2">
          <button type="submit" disabled={busy || !groups.data?.length} className={primary}>
            {busy && <span className="spinner" aria-hidden="true" />}
            {busy ? "Đang tạo…" : "Tạo bài viết"}
          </button>
        </div>
      </form>
    </Card>
  );
}

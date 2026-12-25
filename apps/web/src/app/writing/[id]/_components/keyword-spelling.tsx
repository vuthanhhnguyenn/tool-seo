"use client"; // says that the main keyword was, or may be, mistyped, and changes it everywhere in the article

import { suggestSpelling } from "@seo/shared";
import { useMemo, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, Problem } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { articleTexts } from "../_utils/spelling";

type Props = {
  detail: ArticleDetail;
  /** What the user typed, when the tool already corrected it. */
  typed: string | null;
  settle: () => Promise<boolean>;
  renamed: (next: ArticleDetail, message: string) => void;
};

export function KeywordSpelling({ detail, typed, settle, renamed }: Props) {
  const key = `keyword-kept-${detail.id}`;
  const [kept, setKept] = useState(() => {
    try { return window.localStorage.getItem(key); } catch { return null; }
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suggested = useMemo(() => suggestSpelling(detail.focusKeyword, articleTexts(detail)), [detail]);
  const corrected = typed !== null && typed !== detail.focusKeyword;
  const other = corrected ? typed : suggested;
  if (!other || kept === detail.focusKeyword) return null;

  function keep(keyword: string) {
    setKept(keyword);
    try { window.localStorage.setItem(key, keyword); } catch { /* Storage may be disabled. */ }
  }

  async function rename(keyword: string) {
    setBusy(true);
    setError(null);
    try {
      if (!(await settle())) throw new Error("Chưa lưu được thay đổi đang sửa. Hãy thử lại.");
      const next = await callBe(ArticleDetailSchema, `writing/articles/${detail.id}/keyword`, jsonBody("PUT", { focusKeyword: keyword }));
      if (corrected) keep(keyword);
      renamed(next, `Đã đổi từ khóa chính thành “${keyword}” trong toàn bài.`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3" aria-label="Chính tả của từ khóa chính">
      <p className="text-sm">
        {corrected
          ? <>Tool đã sửa từ khóa chính “{other}” thành <strong>“{detail.focusKeyword}”</strong> theo cách các bài top viết.</>
          : <>Từ khóa chính “{detail.focusKeyword}” có thể gõ sai, vì trong bài đều viết <strong>“{other}”</strong>. Gõ sai làm nhiều mục SEO báo chưa đạt.</>}
      </p>
      {error && <Problem message={error} />}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={busy} onClick={() => void rename(other)}>
          {busy ? "Đang đổi…" : corrected ? "Dùng lại chữ tôi gõ" : "Sửa trong cả bài"}
        </button>
        <button type="button" className={button} disabled={busy} onClick={() => keep(detail.focusKeyword)}>{corrected ? "Đồng ý" : "Giữ nguyên"}</button>
      </div>
    </section>
  );
}

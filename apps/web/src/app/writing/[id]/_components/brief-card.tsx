"use client"; // the brief of one article: what the outline must plan around

import type { OutlineDoc } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, Problem, Spinner, TaskLoading } from "../../../_components/ui";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { ProductPicker } from "./product-picker";

type Props = {
  detail: ArticleDetail;
  /** Null before the first outline exists: only the Hupuna facts box shows then. */
  doc: OutlineDoc | null;
  /** The article changed without remounting the tab (facts saved). */
  patch: (part: Partial<ArticleDetail>) => void;
  /** The Hupuna box, held by the tab so that "Tạo dàn ý" can save it. */
  facts: string;
  setFacts: (value: string) => void;
};

export function BriefCard({ detail, doc, patch, facts, setFacts }: Props) {
  const brief = doc?.brief ?? null;
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const [researching, setResearching] = useState(false);
  async function research() {
    setResearching(true); setError(null);
    try { const next = await callBe(ArticleDetailSchema, `writing/articles/${detail.id}/research`, { method: "POST" }); patch({ research: next.research }); }
    catch (cause) { setError(errorMessage(cause)); } finally { setResearching(false); }
  }
  const [showAllRequired, setShowAllRequired] = useState(false);
  const [showAllChances, setShowAllChances] = useState(false);
  const required = brief?.requiredIdeas.filter((i) => i.id.startsWith("Y")) ?? [];
  const chances = brief?.requiredIdeas.filter((i) => i.id.startsWith("O")) ?? [];
  const counts = brief?.competitorWordCounts ?? [];
  const average = counts.length ? Math.round(counts.reduce((sum, n) => sum + n, 0) / counts.length) : null;

  const visibleRequired = showAllRequired ? required : required.slice(0, 8);
  const visibleChances = showAllChances ? chances : chances.slice(0, 6);

  async function saveFacts() {
    if (facts === detail.facts) return;
    setState("saving");
    setError(null);
    try {
      const next = await callBe(
        ArticleDetailSchema,
        `writing/articles/${detail.id}/facts`,
        jsonBody("PUT", { facts, competitorRunId: detail.competitorRunId }),
      );
      patch({ facts: next.facts, competitorRunId: next.competitorRunId });
      setState("saved");
    } catch (cause) {
      setError(errorMessage(cause));
      setState("idle");
    }
  }

  return (
    <section className="card">
      <details open={!brief} className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
          <span className="inline-block text-xs text-muted transition-transform group-open:rotate-90">▶</span>
          <span>Brief của bài</span>
          {brief && (
            <span className="flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted">
              {required.length > 0 && <span className="badge badge-danger">{required.length} ý đối thủ</span>}
              {chances.length > 0 && <span className="badge badge-blue">{chances.length} cơ hội</span>}
              {average !== null && (
                <span className="rounded-full bg-raised px-2 py-0.5 text-text">TB {average.toLocaleString("vi-VN")} từ</span>
              )}
              {brief.paa.length > 0 && (
                <span className="rounded-full bg-raised px-2 py-0.5 text-text">{brief.paa.length} PAA</span>
              )}
              {facts.trim().length > 0 && (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Có thông tin Hupuna</span>
              )}
            </span>
          )}
          <span className="ml-auto text-xs font-normal text-muted group-open:hidden">Bấm để mở rộng</span>
          <span className="ml-auto hidden text-xs font-normal text-muted group-open:inline">Bấm để thu gọn</span>
        </summary>

        <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3">
          {detail.researchMode && (
            <div className="grid gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Nguồn web</span>
                <button type="button" className={button} disabled={researching} onClick={() => void research()}>
                  {researching && <Spinner />}{researching ? "Đang tìm tài liệu…" : "Tìm lại tài liệu"}
                </button>
              </div>
              {researching && <TaskLoading label="Đang tìm và đọc nguồn web…" detail="Nguồn mới sẽ xuất hiện ở đây khi hoàn tất." />}
              {detail.research?.sources.length ? detail.research.sources.map((source) => (
                <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="link">{source.title}</a>
              )) : <p className="text-muted">Chưa có nguồn web.</p>}
            </div>
          )}
          {!brief && <p className="text-sm text-muted">Dàn ý đầu tiên sẽ dựng brief từ các thông tin dưới đây.</p>}

          {!detail.researchMode && <ProductPicker detail={detail} patch={patch} />}

          {detail.pageType === "rewrite" && detail.source && (
            <div className="grid gap-2 rounded-lg border border-line bg-raised/50 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Bài cũ</span>
                <a href={detail.sourceUrl ?? undefined} target="_blank" rel="noreferrer" className="link truncate">{detail.source.title}</a>
              </div>
              <span className="text-muted">{detail.source.wordCount.toLocaleString("vi-VN")} từ · Đọc ngày {new Date(detail.source.fetchedAt).toLocaleDateString("vi-VN")}</span>
              <details><summary className="cursor-pointer text-accent">Heading cũ ({detail.source.headings.length})</summary><ul className="list-disc pl-5">{detail.source.headings.map((heading, i) => <li key={`${heading.text}-${i}`} className={heading.level === 3 ? "ml-4" : undefined}>{heading.text}</li>)}</ul></details>
            </div>
          )}

          {required.length > 0 && (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">Ý bắt buộc từ đối thủ ({required.length})</span>
                {required.length > 8 && (
                  <button
                    type="button"
                    className="text-xs font-medium text-accent hover:underline"
                    onClick={() => setShowAllRequired((v) => !v)}
                  >
                    {showAllRequired ? "Thu gọn" : `Xem thêm ${required.length - 8} ý`}
                  </button>
                )}
              </div>
              <ul className="flex flex-wrap gap-1.5">
                {visibleRequired.map((idea) => (
                  <li
                    key={idea.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-1 text-xs leading-snug"
                  >
                    <span className="badge badge-danger shrink-0">{idea.id}</span>
                    <span>{idea.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {chances.length > 0 && (
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium">Cơ hội chưa đối thủ nào nói ({chances.length})</span>
                {chances.length > 6 && (
                  <button
                    type="button"
                    className="text-xs font-medium text-accent hover:underline"
                    onClick={() => setShowAllChances((v) => !v)}
                  >
                    {showAllChances ? "Thu gọn" : `Xem thêm ${chances.length - 6} ý`}
                  </button>
                )}
              </div>
              <ul className="flex flex-wrap gap-1.5">
                {visibleChances.map((idea) => (
                  <li
                    key={idea.id}
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-raised px-2 py-1 text-xs leading-snug"
                  >
                    <span className="badge badge-blue shrink-0">{idea.id}</span>
                    <span>{idea.text}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brief && (
            <div className="grid gap-2 rounded-lg bg-raised/60 p-2.5 text-xs text-muted md:grid-cols-2">
              {average !== null && (
                <div>
                  <span className="font-medium text-text">Độ dài top Google:</span> trung bình {average.toLocaleString("vi-VN")} từ{" "}
                  (độ dài bài vẫn theo mục &ldquo;Giọng văn và khung bài&rdquo;).
                </div>
              )}
              <div>
                <span className="font-medium text-text">Tài liệu sản phẩm:</span>{" "}
                {brief.references.length > 0
                  ? brief.references.join(" · ")
                  : "Chưa có tài liệu sản phẩm cho từ khóa này."}
              </div>
              {brief.paa.length > 0 && (
                <div className="md:col-span-2">
                  <span className="font-medium text-text">Câu hỏi PAA ({brief.paa.length}):</span> {brief.paa.join(" · ")}
                </div>
              )}
            </div>
          )}

          {!detail.researchMode && <label className="flex flex-col gap-1 text-sm">
            <span className="font-medium">Thông tin của Hupuna cho bài này</span>
            <textarea
              rows={2}
              className={field}
              value={facts}
              placeholder="Giá, chính sách, ưu điểm riêng mà bài được nói. Bỏ trống thì AI ghi [CẦN BỔ SUNG: …]."
              onChange={(e) => {
                setFacts(e.target.value);
                setState("idle");
              }}
            />
            <span className="flex flex-wrap items-center gap-2">
              <button type="button" className={button} disabled={state === "saving"} onClick={() => void saveFacts()}>
                {state === "saving" && <span className="spinner" aria-hidden="true" />}
                Lưu thông tin
              </button>
              <span role="status" className="text-xs text-muted">
                {state === "saved" ? "Đã lưu" : "Chỉ dùng cho bài này, tối đa 2.000 ký tự."}
              </span>
            </span>
          </label>}

          {error && <Problem message={error} />}
        </div>
      </details>
    </section>
  );
}

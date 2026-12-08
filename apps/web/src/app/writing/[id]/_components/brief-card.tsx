"use client"; // the brief of one article: what the outline must plan around

import { ArticleDetailSchema, type ArticleDetail, type OutlineDoc } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, Problem } from "../../../_components/ui";

type Props = {
  detail: ArticleDetail;
  /** Null before the first outline exists: only the Hupuna facts box shows then. */
  doc: OutlineDoc | null;
  /** Products of the article's group, loaded by the outline tab. */
  products: { id: number; name: string }[];
  /** The article changed without remounting the tab (facts saved). */
  patch: (part: Partial<ArticleDetail>) => void;
  /** The Hupuna box, held by the tab so that "Tạo dàn ý" can save it. */
  facts: string;
  setFacts: (value: string) => void;
};

export function BriefCard({ detail, doc, products, patch, facts, setFacts }: Props) {
  const brief = doc?.brief ?? null;
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const required = brief?.requiredIdeas.filter((i) => i.id.startsWith("Y")) ?? [];
  const chances = brief?.requiredIdeas.filter((i) => i.id.startsWith("O")) ?? [];
  const counts = brief?.competitorWordCounts ?? [];
  const average = counts.length ? Math.round(counts.reduce((sum, n) => sum + n, 0) / counts.length) : null;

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
    <section className="card flex flex-col gap-3">
      <h2 className="font-semibold">Brief của bài</h2>

      {!brief && <p className="text-sm text-muted">Dàn ý đầu tiên sẽ dựng brief từ các thông tin dưới đây.</p>}

      {required.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Ý bắt buộc từ đối thủ</span>
          <ul className="flex flex-col gap-1">
            {required.map((idea) => (
              <li key={idea.id}>
                <span className="badge badge-danger">{idea.id}</span> {idea.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {chances.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Cơ hội chưa đối thủ nào nói</span>
          <ul className="flex flex-col gap-1">
            {chances.map((idea) => (
              <li key={idea.id}>
                <span className="badge badge-blue">{idea.id}</span> {idea.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {average !== null && (
        <p className="text-sm">
          <span className="font-medium">Bài top trung bình {average} từ.</span>{" "}
          <span className="text-muted">Độ dài bài vẫn theo mục &ldquo;Giọng văn và khung bài&rdquo;.</span>
        </p>
      )}

      {brief && brief.paa.length > 0 && (
        <div className="flex flex-col gap-1 text-sm">
          <span className="font-medium">Câu hỏi PAA đã lấy</span>
          <p className="text-muted">{brief.paa.join(" · ")}</p>
        </div>
      )}

      {products.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Sản phẩm catalog tham khảo ({products.length})</summary>
          <p className="mt-1 text-muted">Khi lập dàn ý, tool tự chọn tối đa 12 sản phẩm sát từ khóa nhất trong nhóm.</p>
          <p className="mt-1 max-h-32 overflow-y-auto">{products.map((p) => p.name).join(" · ")}</p>
        </details>
      )}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Thông tin của Hupuna cho bài này</span>
        <textarea
          rows={3}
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
          <span role="status" className="text-muted">
            {state === "saved" ? "Đã lưu" : "Chỉ dùng cho bài này, tối đa 2.000 ký tự."}
          </span>
        </span>
      </label>

      {error && <Problem message={error} />}
    </section>
  );
}

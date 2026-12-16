"use client"; // the three titles, the meta description and the slug of an outline

import type { OutlineDoc } from "@seo/shared";
import { field } from "../../../_components/ui";
import { setTitle } from "../_utils/outline-ops";
import { Counter, LIMITS } from "./counter";
import { Ideas } from "./ideas";

type Props = { articleId: number; doc: OutlineDoc; change: (next: OutlineDoc) => void; before: () => Promise<boolean> };

export function TitleMeta({ articleId, doc, change, before }: Props) {
  const { titles, meta, slug } = doc.outline;
  const h1 = doc.outline.h1 ?? "";
  const chosenTitle = titles[doc.chosenTitle] ?? "";
  const patch = (part: Partial<OutlineDoc["outline"]>) => change({ ...doc, outline: { ...doc.outline, ...part } });

  return (
    <section className="card flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-semibold">Title SEO trên Google (chọn một, sửa được)</legend>
        {titles.map((title, i) => {
          const index = i as 0 | 1 | 2;
          return (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="chosen-title" aria-label={`Chọn tiêu đề ${i + 1}`} checked={doc.chosenTitle === index} onChange={() => change({ ...doc, chosenTitle: index })} />
              <input
                type="text"
                aria-label={`Tiêu đề ${i + 1}`}
                className={`${field} flex-1`}
                id={`outline-title-${i}`} value={title}
                onChange={(e) => change({ ...setTitle(doc, index, e.target.value), chosenTitle: doc.chosenTitle })}
              />
              <Counter text={title} range={LIMITS.title} />
              {doc.chosenTitle === index && <span className="badge">Đang chọn</span>}
            </div>
          );
        })}
        <p className="text-sm text-muted">Phương án AI đưa ra sẽ thay vào Title SEO đang chọn.</p>
        <Ideas articleId={articleId} field="title" before={before} use={(o) => change(setTitle(doc, doc.chosenTitle, o.text))} />
      </fieldset>

      <div className="flex flex-col gap-1.5 border-t border-line pt-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <span className="badge badge-blue">H1</span>
              <span className="font-semibold">Tiêu đề bài viết (H1 trên trang)</span>
            </span>
            <Counter text={h1.trim() || chosenTitle} range={LIMITS.h1} />
          </span>
          <input
            id="outline-h1"
            type="text"
            className={`${field} text-base font-semibold`}
            value={h1}
            placeholder={chosenTitle || "Nhập tiêu đề H1 hiển thị đầu bài viết..."}
            onChange={(e) => patch({ h1: e.target.value })}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
          <span>
            {h1.trim()
              ? "Hiển thị làm H1 đầu bài viết (tách biệt với Title SEO trên Google)."
              : "Đang để trống — khi viết bài sẽ dùng tạm theo Title SEO đang chọn."}
          </span>
          {!h1.trim() && chosenTitle.trim() ? (
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => patch({ h1: chosenTitle })}>
              Lấy từ Title SEO để sửa
            </button>
          ) : null}
        </div>
      </div>

      <details>
        <summary className="cursor-pointer text-sm font-medium">Meta description và đường dẫn</summary>
        <div className="mt-3 flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="flex items-center justify-between gap-2">
                <span className="font-semibold">Meta description</span>
                <Counter text={meta} range={LIMITS.meta} />
              </span>
              <textarea id="outline-meta" rows={3} className={field} value={meta} onChange={(e) => patch({ meta: e.target.value })} />
            </label>
            <Ideas articleId={articleId} field="meta" before={before} use={(o) => patch({ meta: o.text })} />
          </div>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Đường dẫn (slug)</span>
            <input id="outline-slug" type="text" className={field} value={slug} onChange={(e) => patch({ slug: e.target.value })} />
          </label>
        </div>
      </details>
    </section>
  );
}

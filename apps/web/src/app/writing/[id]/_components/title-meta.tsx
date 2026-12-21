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
    <section className="card flex flex-col gap-3">
      <fieldset className="flex flex-col gap-1.5">
        <div className="mb-0.5 flex flex-wrap items-center justify-between gap-2">
          <legend className="text-sm font-semibold">Title SEO trên Google (chọn một, sửa được)</legend>
          <Ideas articleId={articleId} field="title" before={before} use={(o) => change(setTitle(doc, doc.chosenTitle, o.text))} />
        </div>
        {titles.map((title, i) => {
          const index = i as 0 | 1 | 2;
          const active = doc.chosenTitle === index;
          return (
            <div key={i} className="flex items-center gap-2">
              <input
                type="radio"
                name="chosen-title"
                aria-label={`Chọn tiêu đề ${i + 1}`}
                checked={active}
                onChange={() => change({ ...doc, chosenTitle: index })}
              />
              <input
                type="text"
                aria-label={`Tiêu đề ${i + 1}`}
                className={`${field} min-w-0 flex-1 !py-1.5 ${active ? "border-accent/60 font-medium" : ""}`}
                id={`outline-title-${i}`}
                value={title}
                onChange={(e) => change({ ...setTitle(doc, index, e.target.value), chosenTitle: doc.chosenTitle })}
              />
              <Counter text={title} range={LIMITS.title} />
              {active && <span className="badge">Đang chọn</span>}
            </div>
          );
        })}
      </fieldset>

      <div className="grid gap-3 border-t border-line pt-3 md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-2.5">
          <label className="flex flex-col gap-1 text-sm">
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <span className="badge badge-blue">H1</span>
                <span className="font-semibold">Tiêu đề bài viết</span>
              </span>
              <span className="flex items-center gap-2">
                {!h1.trim() && chosenTitle.trim() && (
                  <button type="button" className="text-xs font-medium text-accent hover:underline" onClick={() => patch({ h1: chosenTitle })}>
                    Lấy từ Title
                  </button>
                )}
                <Counter text={h1.trim() || chosenTitle} range={LIMITS.h1} />
              </span>
            </span>
            <input
              id="outline-h1"
              type="text"
              className={`${field} !py-1.5 font-semibold`}
              value={h1}
              placeholder={chosenTitle || "Nhập tiêu đề H1 hiển thị đầu bài viết..."}
              onChange={(e) => patch({ h1: e.target.value })}
            />
          </label>

          <label className="flex flex-col gap-1 text-sm">
            <span className="font-semibold">Đường dẫn (slug)</span>
            <input id="outline-slug" type="text" className={`${field} !py-1.5`} value={slug} onChange={(e) => patch({ slug: e.target.value })} />
          </label>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="flex flex-col gap-1 text-sm">
            <span className="flex items-center justify-between gap-2">
              <span className="font-semibold">Meta description</span>
              <Counter text={meta} range={LIMITS.meta} />
            </span>
            <textarea id="outline-meta" rows={3} className={`${field} !py-1.5`} value={meta} onChange={(e) => patch({ meta: e.target.value })} />
          </label>
          <Ideas articleId={articleId} field="meta" before={before} use={(o) => patch({ meta: o.text })} />
        </div>
      </div>
    </section>
  );
}

"use client"; // one H2 or H3 of the outline, with its own controls

import type { OutlineDoc } from "@seo/shared";
import { useState } from "react";
import { button, field } from "../../../_components/ui";
import { addSection, duplicateSection, moveSection, removeSection, setLevel, updateSection } from "../_utils/outline-ops";

export type SourceOption = { id: string; label: string };

type Props = {
  doc: OutlineDoc;
  index: number;
  sources: SourceOption[];
  change: (next: OutlineDoc) => void;
  rewrite: (index: number) => void;
};

export function OutlineSectionCard({ doc, index, sources, change, rewrite }: Props) {
  const section = doc.outline.sections[index];
  const [keyword, setKeyword] = useState("");
  const last = doc.outline.sections.length - 1;
  const patch = (part: Partial<typeof section>) => change(updateSection(doc, index, part));
  const locked = doc.brief.lockedHeadings.includes(section.heading);
  // Ids the AI used that are no longer in the catalog stay listed, so they can be unticked.
  const options = [...sources, ...section.sourceIds.filter((id) => !sources.some((s) => s.id === id)).map((id) => ({ id, label: "không còn trong nhóm" }))];

  function addKeyword() {
    const text = keyword.trim();
    if (text && !section.secondary.includes(text)) patch({ secondary: [...section.secondary, text] });
    setKeyword("");
  }

  return (
    <section
      className={`card flex flex-col gap-3 ${section.level === 3 ? "ml-6" : ""}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const from = e.dataTransfer.getData("text/section");
        if (from !== "") change(moveSection(doc, Number(from), index));
      }}
    >
      <header className="flex flex-wrap items-center gap-2">
        <span
          draggable
          onDragStart={(e) => e.dataTransfer.setData("text/section", String(index))}
          title="Kéo để đổi chỗ"
          className="cursor-grab px-1 text-muted select-none"
        >
          ⠿
        </span>
        <button type="button" className="badge badge-blue cursor-pointer" disabled={index === 0} title="Đổi H2 / H3" onClick={() => change(setLevel(doc, index, section.level === 2 ? 3 : 2))}>
          H{section.level}
        </button>
        <input type="text" aria-label={`Heading mục ${index + 1}`} className={`${field} min-w-48 flex-1 font-semibold`} value={section.heading} onChange={(e) => patch({ heading: e.target.value })} />
        {locked && <span className="badge">Đã sửa, AI giữ nguyên</span>}
        <button type="button" className={button} aria-label="Đưa lên" disabled={index === 0} onClick={() => change(moveSection(doc, index, index - 1))}>
          ↑
        </button>
        <button type="button" className={button} aria-label="Đưa xuống" disabled={index === last} onClick={() => change(moveSection(doc, index, index + 1))}>
          ↓
        </button>
      </header>

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium">Mục này nói gì</span>
        <textarea rows={2} className={field} value={section.goal} onChange={(e) => patch({ goal: e.target.value })} />
      </label>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">Từ khóa phụ</span>
        {section.secondary.map((k) => (
          <button key={k} type="button" className="chip cursor-pointer" title="Bấm để bỏ" onClick={() => patch({ secondary: section.secondary.filter((x) => x !== k) })}>
            {k} ✕
          </button>
        ))}
        <input
          type="text"
          aria-label="Thêm từ khóa phụ"
          className={field}
          placeholder="Gõ rồi Enter"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
          onBlur={addKeyword}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            addKeyword();
          }}
        />
        <label className="ml-auto flex items-center gap-2">
          <span className="font-medium">Độ dài</span>
          <input
            type="number"
            min={1}
            step={50}
            className={`${field} w-24`}
            value={section.targetWords}
            onChange={(e) => Number(e.target.value) >= 1 && patch({ targetWords: Math.round(Number(e.target.value)) })}
          />
          <span className="text-muted">từ</span>
        </label>
      </div>

      <details className="text-sm">
        <summary className="cursor-pointer font-medium">Nguồn dữ liệu của mục ({section.sourceIds.length})</summary>
        <ul className="mt-2 grid max-h-48 gap-1 overflow-y-auto sm:grid-cols-2">
          {options.map((s) => (
            <li key={s.id}>
              <label className="flex items-start gap-2">
                <input
                  type="checkbox"
                  checked={section.sourceIds.includes(s.id)}
                  onChange={(e) => patch({ sourceIds: e.target.checked ? [...section.sourceIds, s.id] : section.sourceIds.filter((x) => x !== s.id) })}
                />
                <span>
                  {s.label} <span className="text-muted">({s.id})</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </details>

      <footer className="flex flex-wrap gap-2">
        <button type="button" className={button} onClick={() => rewrite(index)}>
          AI viết lại mục này
        </button>
        <button type="button" className={button} onClick={() => change(addSection(doc, index, section.level))}>
          Thêm mục dưới
        </button>
        <button type="button" className={button} onClick={() => change(duplicateSection(doc, index))}>
          Nhân bản
        </button>
        <button type="button" className="link ml-auto" onClick={() => window.confirm(`Xóa mục "${section.heading}"?`) && change(removeSection(doc, index))}>
          Xóa mục
        </button>
      </footer>
    </section>
  );
}

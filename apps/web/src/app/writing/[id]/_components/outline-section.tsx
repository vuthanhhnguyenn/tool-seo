"use client"; // one H2 or H3 of the outline, with its own scope and controls

import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";

import type { FindingDto, OutlineDoc } from "@seo/shared";
import { useState } from "react";
import { button, field } from "../../../_components/ui";
import { deaccent } from "../_utils/keyword-set";
import { splitAngleLabel } from "../../_utils/article-contract";
import {
  addMustCover,
  addNeedsData,
  addSection,
  addTerm,
  duplicateSection,
  moveSection,
  removeMustCover,
  removeNeedsData,
  removeSection,
  removeTerm,
  setLevel,
  updateSection,
} from "../_utils/outline-ops";

type Props = {
  doc: OutlineDoc;
  index: number;
  /** Rule findings about this section: their quote is the heading. */
  findings: FindingDto[];
  change: (next: OutlineDoc) => void;
  rewrite: (index: number) => void;
};

export function OutlineSectionCard({ doc, index, findings, change, rewrite }: Props) {
  const section = doc.outline.sections[index];
  const last = doc.outline.sections.length - 1;
  const patch = (part: Partial<typeof section>) => change(updateSection(doc, index, part));
  const locked = doc.brief.lockedHeadings.includes(section.heading);
  const longTail = new Set(doc.brief.keywordSet.longTail.map((item) => deaccent(item.keyword)));

  function addSecondary(text: string) {
    const value = text.trim();
    if (value && !section.secondary.includes(value)) patch({ secondary: [...section.secondary, value] });
  }
  const angle = splitAngleLabel(section.angle ?? section.goal);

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
        <span className="flex items-center gap-2 font-medium">Mục này nói gì {angle.label && <span className={`badge ${angle.label === "Giữ" ? "bg-emerald-100 text-emerald-700" : angle.label === "Sửa" ? "bg-amber-100 text-amber-800" : "badge-blue"}`}>{angle.label}</span>}</span>
        <textarea rows={2} className={field} value={angle.text} onChange={(e) => patch({ angle: angle.label ? `${angle.label}: ${e.target.value}` : e.target.value })} />
      </label>

      <ChipRow
        label="Phải nói"
        values={section.mustCover}
        placeholder="Thêm ý phải nói"
        add={(text) => change(addMustCover(doc, index, text))}
        remove={(text) => change(removeMustCover(doc, index, text))}
      />

      <ChipRow
        label="Cụm nên có"
        values={section.terms}
        placeholder="Thêm cụm LSI hoặc thực thể"
        add={(text) => change(addTerm(doc, index, text))}
        remove={(text) => change(removeTerm(doc, index, text))}
      />

      <ChipRow
        label="Từ khóa phụ"
        values={section.secondary}
        placeholder="Thêm từ khóa phụ"
        add={addSecondary}
        remove={(text) => patch({ secondary: section.secondary.filter((x) => x !== text) })}
        badge={(text) => (longTail.has(deaccent(text)) ? "dài" : null)}
      />

      <ChipRow
        label="Cần bổ sung"
        values={section.needsData}
        placeholder="Thêm thông tin mục này cần"
        add={(text) => change(addNeedsData(doc, index, text))}
        remove={(text) => change(removeNeedsData(doc, index, text))}
      />

      <label className="flex items-center gap-2 text-sm">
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

      {findings.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {findings.map((f, i) => (
            <li key={`${f.ruleId}-${i}`}>
              <StatusBadge {...statusInfo("rule", f.level)} />{" "}
              <span className="text-muted">{f.ruleId}</span> {f.message}
            </li>
          ))}
        </ul>
      )}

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

/** One chip list of the section: "Phải nói", "Cụm nên có", "Từ khóa phụ", "Cần bổ sung". */
function ChipRow({
  label,
  values,
  placeholder,
  add,
  remove,
  badge,
}: {
  label: string;
  values: string[];
  placeholder: string;
  add: (text: string) => void;
  remove: (text: string) => void;
  badge?: (text: string) => string | null;
}) {
  const [draft, setDraft] = useState("");
  const submit = () => {
    add(draft);
    setDraft("");
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="font-medium">{label}</span>
      {values.length === 0 && <span className="text-muted">(chưa có)</span>}
      {values.map((text) => (
        <span key={text} className="chip">
          <button type="button" className="cursor-pointer" title="Bấm để bỏ" onClick={() => remove(text)}>
            {text} ✕
          </button>
          {badge?.(text) && <span className="text-muted"> · {badge(text)}</span>}
        </span>
      ))}
      <input
        type="text"
        aria-label={label}
        className={field}
        placeholder={placeholder}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={submit}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          submit();
        }}
      />
    </div>
  );
}

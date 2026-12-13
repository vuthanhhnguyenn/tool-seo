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
  moveHeadingGroup,
  moveSection,
  removeMustCover,
  removeNeedsData,
  removeSection,
  removeTerm,
  setLevel,
  updateSection,
} from "../_utils/outline-ops";

type EvidenceRecordView = {
  id: string;
  kind: string;
  title: string;
  url: string | null;
  excerpt: string;
};

type Section = OutlineDoc["outline"]["sections"][number];
type SectionWithSources = Section & { sourceIds?: string[] };

type Props = {
  doc: OutlineDoc;
  index: number;
  /** Rule findings about this section: their quote is the heading. */
  findings: FindingDto[];
  change: (next: OutlineDoc) => void;
  rewrite: (index: number) => void;
};

export function OutlineSectionCard({ doc, index, findings, change, rewrite }: Props) {
  const section = doc.outline.sections[index] as SectionWithSources;
  const last = doc.outline.sections.length - 1;
  const patch = (part: Partial<Section>) => change(updateSection(doc, index, part));
  const locked = doc.brief.lockedHeadings.includes(section.heading);
  const longTail = new Set(doc.brief.keywordSet.longTail.map((item) => deaccent(item.keyword)));
  const evidence = (doc as OutlineDoc & { evidence?: EvidenceRecordView[] }).evidence;
  const validEvidenceIds = new Set((evidence ?? []).map((item) => item.id));
  const selectedIds = (section.sourceIds ?? []).filter((id) => validEvidenceIds.has(id));
  const h2Indices = doc.outline.sections.flatMap((item, i) => item.level === 2 ? [i] : []);
  const h2Position = h2Indices.indexOf(index);
  const previousH2 = h2Position > 0 ? h2Indices[h2Position - 1] : -1;
  const nextH2 = h2Position >= 0 ? h2Indices[h2Position + 1] ?? -1 : -1;
  const upTarget = section.level === 2 ? previousH2 : index - 1;
  const downTarget = section.level === 2 ? nextH2 : index + 1;

  function moveTo(target: number) {
    if (target < 0 || target >= doc.outline.sections.length) return;
    change(section.level === 2 ? moveHeadingGroup(doc, index, target) : moveSection(doc, index, target));
  }

  function changeSources(id: string, checked: boolean) {
    if (!validEvidenceIds.has(id)) return;
    const nextIds = new Set(selectedIds);
    if (checked) nextIds.add(id);
    else nextIds.delete(id);
    change({
      ...doc,
      outline: {
        ...doc.outline,
        sections: doc.outline.sections.map((item, i) => i === index ? { ...item, sourceIds: [...nextIds] } : item),
      },
    });
  }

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
        const fromIndex = Number(from);
        if (from === "" || !Number.isInteger(fromIndex)) return;
        const dragged = doc.outline.sections[fromIndex];
        if (dragged?.level === 2) change(moveHeadingGroup(doc, fromIndex, index));
        else change(moveSection(doc, fromIndex, index));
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
        <span className="badge badge-blue">H{section.level}</span>
        <strong className="min-w-0 flex-1 break-words">{section.heading || "Chưa đặt tiêu đề"}</strong>
        {locked && <span className="badge">Đã sửa, AI giữ nguyên</span>}
        {findings.length > 0 && <span className="badge">{findings.length} lỗi</span>}
        <button type="button" className={button} aria-label="Đưa lên" disabled={upTarget < 0} onClick={() => moveTo(upTarget)}>
          ↑
        </button>
        <button type="button" className={button} aria-label="Đưa xuống" disabled={downTarget < 0 || downTarget >= last + 1} onClick={() => moveTo(downTarget)}>
          ↓
        </button>
      </header>

      <details>
        <summary className="cursor-pointer text-sm font-medium">Chi tiết và chỉnh sửa mục</summary>
        <div className="mt-3 flex flex-col gap-3">
          <header className="flex flex-wrap items-center gap-2">
            <button type="button" className="badge badge-blue cursor-pointer" disabled={index === 0} title="Đổi H2 / H3" onClick={() => change(setLevel(doc, index, section.level === 2 ? 3 : 2))}>
              Đổi H{section.level} / H{section.level === 2 ? 3 : 2}
            </button>
            <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
              <span className="font-medium">Tiêu đề mục</span>
              <input id={`outline-heading-${index}`} type="text" aria-label={`Heading mục ${index + 1}`} className={`${field} font-semibold`} value={section.heading} onChange={(e) => patch({ heading: e.target.value })} />
            </label>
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
            inputId={`outline-secondary-${index}`}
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

          {evidence && (
            <section className="grid gap-2 rounded-lg border border-line p-3">
              <h3 className="font-medium">Căn cứ cho mục này</h3>
              {evidence.length === 0 ? (
                <p className="text-sm text-muted">Chưa có nguồn được lưu trong dàn ý.</p>
              ) : (
                <ul className="grid gap-2">
                  {evidence.map((item) => (
                    <li key={item.id} className="rounded-md bg-raised p-2 text-sm">
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(item.id)}
                          onChange={(e) => changeSources(item.id, e.target.checked)}
                        />
                        <span className="grid min-w-0 gap-1">
                          <span className="font-medium">{item.title} <span className="badge">{item.kind}</span></span>
                          {item.url && <span className="break-all text-xs text-muted">{item.url}</span>}
                          <span className="whitespace-pre-wrap text-muted">{item.excerpt}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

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
        </div>
      </details>
    </section>
  );
}

/** One chip list of the section: "Phải nói", "Cụm nên có", "Cần bổ sung". */
function ChipRow({
  inputId,
  label,
  values,
  placeholder,
  add,
  remove,
  badge,
}: {
  inputId?: string;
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
        id={inputId}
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

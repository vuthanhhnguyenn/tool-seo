"use client"; // one H2 or H3 of the outline, with its own scope and controls

import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";

import type { FindingDto, OutlineDoc } from "@seo/shared";
import { useState, type ReactNode } from "react";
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
  /** The box that asks the AI to rewrite this section. */
  prompt: ReactNode;
};

export function OutlineSectionCard({ doc, index, findings, change, prompt }: Props) {
  const [asking, setAsking] = useState(false);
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
    <details
      className={`rounded-xl border border-line bg-surface px-3 py-2 transition-colors open:border-accent/40 ${section.level === 3 ? "ml-5" : ""}`}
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
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
        <span
          draggable
          onDragStart={(e) => e.dataTransfer.setData("text/section", String(index))}
          title="Kéo để đổi chỗ"
          className="cursor-grab px-0.5 text-muted select-none"
        >
          ⠿
        </span>
        <span className="badge badge-blue">H{section.level}</span>
        <strong className="min-w-0 flex-1 break-words text-sm font-semibold">{section.heading || "Chưa đặt tiêu đề"}</strong>
        {locked && <span className="badge !py-0 text-[11px]">Giữ nguyên</span>}
        {findings.length > 0 && <span className="badge bg-amber-100 !py-0 text-[11px] text-amber-800">{findings.length} lỗi</span>}
        <span className="shrink-0 text-[11px] tabular-nums text-muted">
          {section.targetWords} từ{section.linkTargets?.length ? ` · ${section.linkTargets.length} link` : ""}
        </span>
        <span className="shrink-0 text-xs text-muted" aria-hidden="true">▾</span>
      </summary>

      <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5">
        <header className="flex flex-wrap items-end gap-2">
          <button
            type="button"
            className="badge badge-blue h-[38px] shrink-0 cursor-pointer px-2.5"
            disabled={index === 0}
            title="Đổi H2 / H3"
            onClick={() => change(setLevel(doc, index, section.level === 2 ? 3 : 2))}
          >
            Đổi H{section.level} / H{section.level === 2 ? 3 : 2}
          </button>
          <label className="flex min-w-48 flex-1 flex-col gap-1 text-xs">
            <span className="font-medium text-muted">Tiêu đề mục</span>
            <input
              id={`outline-heading-${index}`}
              type="text"
              aria-label={`Heading mục ${index + 1}`}
              className={`${field} !py-1.5 text-sm font-semibold`}
              value={section.heading}
              onChange={(e) => patch({ heading: e.target.value })}
            />
          </label>
          <label className="flex shrink-0 flex-col gap-1 text-xs">
            <span className="font-medium text-muted">Độ dài (từ)</span>
            <input
              type="number"
              aria-label="Độ dài (từ)"
              min={1}
              step={50}
              className={`${field} w-20 !px-2 !py-1.5 text-sm`}
              value={section.targetWords}
              onChange={(e) => Number(e.target.value) >= 1 && patch({ targetWords: Math.round(Number(e.target.value)) })}
            />
          </label>
        </header>

        <label className="flex flex-col gap-1 text-xs">
          <span className="flex items-center gap-2 font-medium text-muted">
            Mục này nói gì
            {angle.label && (
              <span className={`badge ${angle.label === "Giữ" ? "bg-emerald-100 text-emerald-700" : angle.label === "Sửa" ? "bg-amber-100 text-amber-800" : "badge-blue"}`}>
                {angle.label}
              </span>
            )}
          </span>
          <textarea
            rows={2}
            className={`${field} !py-1.5 text-sm`}
            value={angle.text}
            onChange={(e) => patch({ angle: angle.label ? `${angle.label}: ${e.target.value}` : e.target.value })}
          />
        </label>

        <ChipRow
          label="Phải nói"
          values={section.mustCover}
          placeholder="Thêm ý phải nói"
          add={(text) => change(addMustCover(doc, index, text))}
          remove={(text) => change(removeMustCover(doc, index, text))}
        />

        <details className="rounded-lg border border-line bg-raised/20 px-3 py-2">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 text-xs font-medium text-muted hover:text-text">
            <span>Tùy chọn SEO, Liên kết &amp; Căn cứ</span>
            <span className="text-[11px]">
              {[
                section.linkTargets?.length ? `${section.linkTargets.length} link` : "",
                section.terms.length ? `${section.terms.length} cụm LSI` : "",
                section.secondary.length ? `${section.secondary.length} từ phụ` : "",
                section.needsData.length ? `${section.needsData.length} cần bổ sung` : "",
                evidence ? `${selectedIds.length}/${evidence.length} căn cứ` : "",
              ]
                .filter(Boolean)
                .join(" · ") || "Mở rộng để chỉnh"}
            </span>
          </summary>

          <div className="mt-2.5 flex flex-col gap-2.5 border-t border-line pt-2.5">
            <div className="grid gap-2.5 md:grid-cols-2">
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
            </div>

            <ChipRow
              label="Cần bổ sung"
              values={section.needsData}
              placeholder="Thêm thông tin mục này cần"
              add={(text) => change(addNeedsData(doc, index, text))}
              remove={(text) => change(removeNeedsData(doc, index, text))}
            />

            <details className="rounded-md border border-line bg-surface px-2.5 py-1.5">
              <summary className="cursor-pointer text-xs font-medium text-muted hover:text-text">
                Liên kết mục này{!!section.linkTargets?.length && ` (${section.linkTargets.length})`}
              </summary>
              <div className="mt-2 grid gap-2">
                {!!section.linkTargets?.length && (
                  <ul className="grid gap-1.5">
                    {section.linkTargets.map(target => (
                      <li key={target.targetId} className="flex flex-wrap items-start justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="badge !py-0 !text-[10px]">{target.kind === "external" ? "Liên kết ngoài" : "Liên kết nội bộ"}</span>
                          <p className="break-words font-medium">{target.title}</p>
                          <p className="break-all text-[11px] text-muted">{target.url}</p>
                          {target.purpose && <p className="text-[11px] text-muted">{target.purpose}</p>}
                        </div>
                        <button type="button" className={`${button} !px-2 !py-1 text-xs`} onClick={() => patch({
                          linkTargets: section.linkTargets?.filter(item => item.targetId !== target.targetId),
                        })}>Bỏ liên kết</button>
                      </li>
                    ))}
                  </ul>
                )}
                {(section.linkTargets?.length ?? 0) < 2 && (
                  <AddLink add={(title, url, kind, purpose) => patch({
                    linkTargets: [...(section.linkTargets ?? []), { targetId: `manual:${url}`, title, url, kind, purpose }],
                  })} />
                )}
              </div>
            </details>

            {evidence && (
              <details className="rounded-md border border-line bg-surface px-2.5 py-1.5">
                <summary className="cursor-pointer text-xs font-medium text-muted hover:text-text">
                  Căn cứ cho mục này ({selectedIds.length}/{evidence.length} đã chọn)
                </summary>
                <div className="mt-2">
                  {evidence.length === 0 ? (
                    <p className="text-xs text-muted">Chưa có nguồn được lưu trong dàn ý.</p>
                  ) : (
                    <ul className="grid gap-1.5">
                      {evidence.map((item) => (
                        <li key={item.id} className="rounded-md bg-raised/60 px-2 py-1.5 text-xs">
                          <label className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              className="mt-0.5"
                              checked={selectedIds.includes(item.id)}
                              onChange={(e) => changeSources(item.id, e.target.checked)}
                            />
                            <span className="grid min-w-0 gap-0.5">
                              <span className="font-medium">
                                {item.title} <span className="badge !py-0 !text-[10px]">{item.kind}</span>
                              </span>
                              {item.url && <span className="truncate text-[11px] text-muted">{item.url}</span>}
                            </span>
                          </label>
                          <details className="mt-1 pl-6">
                            <summary className="link cursor-pointer text-[11px]">Xem nội dung</summary>
                            <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap text-[11px] text-muted">{item.excerpt}</p>
                          </details>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </details>
            )}
          </div>
        </details>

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

          <footer className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={`${button} !px-2.5 !py-1 text-xs`} aria-expanded={asking} onClick={() => setAsking(!asking)}>
              AI viết lại mục này
            </button>
            <button type="button" className={`${button} !px-2.5 !py-1 text-xs`} onClick={() => change(addSection(doc, index, section.level))}>
              Thêm mục dưới
            </button>
            <button type="button" className={`${button} !px-2.5 !py-1 text-xs`} onClick={() => change(duplicateSection(doc, index))}>
              Nhân bản
            </button>
            <div className="flex items-center gap-1">
              <button type="button" className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:bg-raised hover:text-text disabled:opacity-40" aria-label="Đưa lên" title="Đưa mục lên" disabled={upTarget < 0} onClick={() => moveTo(upTarget)}>
                ↑
              </button>
              <button type="button" className="rounded-md border border-line px-2 py-1 text-xs text-muted hover:bg-raised hover:text-text disabled:opacity-40" aria-label="Đưa xuống" title="Đưa mục xuống" disabled={downTarget < 0 || downTarget >= last + 1} onClick={() => moveTo(downTarget)}>
                ↓
              </button>
            </div>
            <button type="button" className="link ml-auto text-xs" onClick={() => window.confirm(`Xóa mục "${section.heading}"?`) && change(removeSection(doc, index))}>
              Xóa mục
            </button>
          </footer>
          {asking && prompt}
      </div>
    </details>
  );
}

function AddLink({ add }: { add: (title: string, url: string, kind: "page" | "external", purpose?: string) => void }) {
  const [kind, setKind] = useState<"page" | "external">("page");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [purpose, setPurpose] = useState("");
  const [error, setError] = useState("");

  function submit() {
    const address = url.trim();
    let destination: URL;
    try {
      destination = new URL(address);
    } catch {
      return setError("Dán địa chỉ đầy đủ, bắt đầu bằng https:// hoặc http://.");
    }
    if (!["https:", "http:"].includes(destination.protocol) || destination.username || destination.password) {
      return setError("Dùng địa chỉ trang web công khai.");
    }
    const internal = destination.hostname.replace(/^www\./, "") === "hupuna.com";
    if (internal !== (kind === "page")) return setError("Chọn loại liên kết phù hợp với địa chỉ đã nhập.");
    if (!title.trim()) return setError("Nhập tên trang");
    add(title.trim(), address, kind, purpose.trim() || undefined);
    setUrl("");
    setTitle("");
    setPurpose("");
    setError("");
  }

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <select aria-label="Loại liên kết" className={field} value={kind} onChange={(e) => {
        setKind(e.target.value === "external" ? "external" : "page");
        setError("");
      }}>
        <option value="page">Nội bộ</option>
        <option value="external">Bên ngoài</option>
      </select>
      <input type="url" aria-label="Địa chỉ liên kết" className={`${field} min-w-0 flex-1`} placeholder={kind === "page" ? "https://hupuna.com/…" : "https://…"} value={url} onChange={(e) => setUrl(e.target.value)} />
      <input type="text" aria-label="Tên trang liên kết" className={`${field} min-w-0`} placeholder="Tên trang" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input type="text" aria-label="Mục đích dẫn link" className={`${field} min-w-0 flex-1`} placeholder="Dẫn người đọc đến đâu? (tùy chọn)" value={purpose} onChange={(e) => setPurpose(e.target.value)} />
      <button type="button" className={button} onClick={submit}>Thêm liên kết</button>
      {kind === "external" && <p className="w-full text-xs text-muted">Nguồn bên ngoài cần nằm trong danh sách cho phép.</p>}
      {error && <p role="alert" className="w-full text-danger">{error}</p>}
    </div>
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

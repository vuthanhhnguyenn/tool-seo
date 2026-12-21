// Pure edits of an outline. Each returns a new document; the input is never changed.
import type { OutlineDoc } from "@seo/shared";

type Section = OutlineDoc["outline"]["sections"][number];

const withOutline = (doc: OutlineDoc, patch: Partial<OutlineDoc["outline"]>): OutlineDoc => ({ ...doc, outline: { ...doc.outline, ...patch } });

/** The first section can only be an H2: an H3 needs a parent above it. */
function withSections(doc: OutlineDoc, sections: Section[]): OutlineDoc {
  const fixed = sections.map((s, i) => (i === 0 && s.level === 3 ? { ...s, level: 2 as const } : s));
  return withOutline(doc, { sections: fixed });
}

const blank = (level: 2 | 3): Section => ({ heading: "Mục mới", level, angle: "", mustCover: [], secondary: [], terms: [], needsData: [], targetWords: 200 });

/** Inserts after `afterIndex`; -1 puts the section first. */
export function addSection(doc: OutlineDoc, afterIndex: number, level: 2 | 3): OutlineDoc {
  return withSections(doc, doc.outline.sections.toSpliced(afterIndex + 1, 0, blank(level)));
}

export function removeSection(doc: OutlineDoc, index: number): OutlineDoc {
  return withSections(doc, doc.outline.sections.toSpliced(index, 1));
}

export function duplicateSection(doc: OutlineDoc, index: number): OutlineDoc {
  const copy = structuredClone(doc.outline.sections[index]);
  return withSections(doc, doc.outline.sections.toSpliced(index + 1, 0, copy));
}

export function moveSection(doc: OutlineDoc, from: number, to: number): OutlineDoc {
  const { sections } = doc.outline;
  if (from === to || !sections[from] || !sections[to]) return doc;
  return withSections(doc, sections.toSpliced(from, 1).toSpliced(to, 0, sections[from]));
}

/** Moves an H2 and all following H3s as one group; `to` may target any section in a group. */
export function moveHeadingGroup(doc: OutlineDoc, from: number, to: number): OutlineDoc {
  const { sections } = doc.outline;
  if (!sections[from] || sections[from].level !== 2 || !sections[to]) return doc;

  const groupAt = (index: number) => {
    let start = index;
    while (start > 0 && sections[start].level !== 2) start -= 1;
    if (sections[start].level !== 2) return null;
    let end = start + 1;
    while (end < sections.length && sections[end].level !== 2) end += 1;
    return { start, end };
  };

  const source = groupAt(from);
  const destination = groupAt(to);
  if (!source || !destination || source.start === destination.start) return doc;

  const moved = sections.slice(source.start, source.end);
  const remaining = [...sections.slice(0, source.start), ...sections.slice(source.end)];
  const movingDown = destination.start > source.start;
  const removedBeforeDestination = movingDown ? source.end - source.start : 0;
  const destinationEnd = destination.end - removedBeforeDestination;
  const insertion = movingDown ? destinationEnd : destination.start;
  return withSections(doc, [...remaining.slice(0, insertion), ...moved, ...remaining.slice(insertion)]);
}

export function updateSection(doc: OutlineDoc, index: number, patch: Partial<Section>): OutlineDoc {
  return withSections(doc, doc.outline.sections.map((s, i) => (i === index ? { ...s, ...patch } : s)));
}

export function setLevel(doc: OutlineDoc, index: number, level: 2 | 3): OutlineDoc {
  return index === 0 && level === 3 ? doc : updateSection(doc, index, { level });
}

/** Chip lists of one section: "Phải nói" (`mustCover`), `terms`, `needsData`. */
type ChipList = "mustCover" | "terms" | "needsData";

function addChip(doc: OutlineDoc, index: number, list: ChipList, text: string): OutlineDoc {
  const value = text.trim();
  const current = doc.outline.sections[index]?.[list];
  if (!value || !current || current.includes(value)) return doc;
  return updateSection(doc, index, { [list]: [...current, value] });
}

function removeChip(doc: OutlineDoc, index: number, list: ChipList, text: string): OutlineDoc {
  const current = doc.outline.sections[index]?.[list];
  if (!current) return doc;
  return updateSection(doc, index, { [list]: current.filter((x) => x !== text) });
}

export const addMustCover = (doc: OutlineDoc, index: number, text: string): OutlineDoc => addChip(doc, index, "mustCover", text);
export const removeMustCover = (doc: OutlineDoc, index: number, text: string): OutlineDoc => removeChip(doc, index, "mustCover", text);
export const addTerm = (doc: OutlineDoc, index: number, text: string): OutlineDoc => addChip(doc, index, "terms", text);
export const removeTerm = (doc: OutlineDoc, index: number, text: string): OutlineDoc => removeChip(doc, index, "terms", text);
export const addNeedsData = (doc: OutlineDoc, index: number, text: string): OutlineDoc => addChip(doc, index, "needsData", text);
export const removeNeedsData = (doc: OutlineDoc, index: number, text: string): OutlineDoc => removeChip(doc, index, "needsData", text);

export function setTitle(doc: OutlineDoc, chosen: 0 | 1 | 2, text: string): OutlineDoc {
  const titles: [string, string, string] = [...doc.outline.titles];
  titles[chosen] = text;
  return { ...withOutline(doc, { titles }), chosenTitle: chosen };
}

export const addFaq = (doc: OutlineDoc): OutlineDoc => withOutline(doc, { faq: [...doc.outline.faq, ""] });
export const removeFaq = (doc: OutlineDoc, index: number): OutlineDoc => withOutline(doc, { faq: doc.outline.faq.toSpliced(index, 1) });
export const updateFaq = (doc: OutlineDoc, index: number, text: string): OutlineDoc =>
  withOutline(doc, { faq: doc.outline.faq.map((q, i) => (i === index ? text : q)) });

export function sectionText(s: OutlineDoc["outline"]["sections"][number]): string {
  return [
    `H${s.level}: ${s.heading}`,
    `Mục này nói gì: ${s.angle ?? s.goal ?? ""}`,
    `Phải nói: ${s.mustCover.join("; ") || "(không)"}`,
    `Từ khóa phụ: ${s.secondary.join("; ") || "(không)"}`,
    `Cụm nên có: ${s.terms.join("; ") || "(không)"}`,
    `Cần bổ sung: ${s.needsData.join("; ") || "(không)"} · ${s.targetWords} từ`,
    `Liên kết: ${s.linkTargets?.map((t) => t.title).join("; ") || "(không)"}`,
  ].join("\n");
}

/** The outline as plain lines, for showing what an AI proposal changes. */
export function outlineText(doc: OutlineDoc): string {
  const o = doc.outline;
  const sections = o.sections.map(sectionText);
  return [
    ...o.titles.map((t, i) => `Title SEO ${i + 1}: ${t}`),
    ...(o.h1 ? [`H1: ${o.h1}`] : []),
    `Meta: ${o.meta}`,
    `Slug: ${o.slug}`,
    ...sections,
    ...o.faq.map((q) => `Hỏi: ${q}`),
  ].join("\n");
}

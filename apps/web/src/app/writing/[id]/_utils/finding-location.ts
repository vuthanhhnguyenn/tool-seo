import type { DraftDoc, FindingDto } from "@seo/shared";
import type { NavId } from "../_components/section-nav";

type Field = { name: string; part: NavId; label: string; text: string; index?: number };
export type Location = Field & { start: number; end: number; approximate?: boolean };

export function draftFields({ draft, faq }: DraftDoc): Field[] {
  const result: Field[] = [
    { name: "title", part: "head", label: "Tiêu đề SEO", text: draft.title },
    { name: "meta", part: "head", label: "Mô tả", text: draft.meta },
    { name: "slug", part: "head", label: "Đường dẫn", text: draft.slug },
    { name: "h1", part: "head", label: "Tiêu đề H1", text: draft.h1 ?? "" },
    { name: "intro", part: -1, label: "Mở bài", text: draft.intro },
  ];
  draft.sections.forEach(({ heading, text }, index) => {
    result.push({ name: "heading", index, part: index, label: heading, text: heading },
      { name: "section", index, part: index, label: heading, text });
  });
  faq.forEach(({ question, answer }, index) => {
    result.push({ name: "faqQuestion", part: "faq", index, text: question, label: `Câu hỏi ${index + 1}` },
      { name: "faqAnswer", part: "faq", index, text: answer, label: `Trả lời ${index + 1}` });
  });
  return result;
}

/** The field to review even when the finding's previous range no longer matches. */
export function findingField(fields: Field[], finding: FindingDto): Field | undefined {
  const { target, ruleId } = finding;
  if (target) return fields.find(field => field.name === target.field && field.index === target.index);
  const name = ruleId === "OL-01" ? "title" : ruleId === "OL-03" ? "meta"
    : ruleId === "OL-19" ? "slug" : undefined;
  return name ? fields.find(field => field.name === name) : undefined;
}

export function locate(fields: Field[], finding: FindingDto): Location[] {
  const { target, quote } = finding;
  const field = findingField(fields, finding);
  const shortened = quote?.replace(/(?:…|\.{3})\s*$/u, "").trimEnd();
  if (target) {
    if (!field) return [];
    const { start, end, context } = target;
    if (start < 0 || end <= start || end > field.text.length) return [];
    const selected = field.text.slice(start, end);
    if (quote && selected !== quote && selected !== shortened) return [];
    if (context && (!field.text.slice(0, start).endsWith(context.before)
      || !field.text.startsWith(context.after, end))) return [];
    return [{ ...field, start, end }];
  }

  if (!quote && finding.ruleId === "WR-17") {
    const intro = fields.find(field => field.name === "intro");
    const last = fields.filter(field => field.name === "section").at(-1) ?? intro;
    if (intro && finding.message.includes("100 từ đầu")) return [{ ...intro, start: 0, end: 0 }];
    if (last && finding.message.includes("đoạn cuối")) {
      return [{ ...last, start: last.text.length, end: last.text.length }];
    }
  }
  if (!quote) return field ? [{ ...field, start: 0, end: field.text.length }] : [];

  const candidates = field ? [field] : fields;
  const hits: Location[] = [];
  for (const candidate of candidates) {
    for (let start = candidate.text.indexOf(quote); start >= 0; start = candidate.text.indexOf(quote, start + 1)) {
      hits.push({ ...candidate, start, end: start + quote.length });
    }
  }

  // Older reports sometimes collapse whitespace or truncate the quote. Use these hits to guide manual edits.
  if (!hits.length && shortened?.trim()) {
    const words = shortened.trim().split(/\s+/);
    const pattern = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "gu");
    for (const candidate of candidates) {
      for (const match of candidate.text.matchAll(pattern)) {
        hits.push({ ...candidate, start: match.index!, end: match.index! + match[0].length, approximate: true });
      }
    }
  }
  return hits;
}

export function nextHit(count: number, current: number, delta: 1 | -1): number {
  if (count <= 0) return -1;
  if (current < 0 || current >= count) return delta === 1 ? 0 : count - 1;
  return (current + delta + count) % count;
}

// Measure the selected line using the textarea's own font and wrapping.
function lineOffset(input: HTMLTextAreaElement, start: number) {
  const mirror = document.createElement("div");
  const style = getComputedStyle(input);
  for (const key of [
    "font", "line-height", "letter-spacing", "word-spacing", "white-space", "overflow-wrap",
    "word-break", "padding", "tab-size", "text-indent", "direction",
  ]) {
    mirror.style.setProperty(key, style.getPropertyValue(key));
  }
  Object.assign(mirror.style, {
    position: "fixed", visibility: "hidden", top: "0", left: "0",
    boxSizing: "border-box", width: `${input.clientWidth}px`,
  });
  const text = document.createTextNode(input.value + "\u200b");
  mirror.append(text);
  document.body.append(mirror);
  const range = document.createRange();
  range.setStart(text, start);
  range.setEnd(text, start + 1);
  const y = range.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
  mirror.remove();
  return input.clientTop + y;
}

/** Call after the target field is mounted and visible. Returns false if the hit is stale or hidden. */
export function focusLocation(hit: Location): boolean {
  const part = document.getElementById(`part-${hit.part}`);
  const row = hit.part === "faq" ? `[data-row="${hit.index}"]` : "";
  const node = part?.querySelector<HTMLElement>(`[data-jump="${hit.name}"]${row}`);
  if (!node) return false;

  const textarea = node instanceof HTMLTextAreaElement;
  const input = textarea || node instanceof HTMLInputElement;
  const text = input ? node.value : node.textContent;
  if (text !== hit.text || hit.start < 0 || hit.end < hit.start || hit.end > hit.text.length
    || !node.getClientRects().length) return false;

  node.focus({ preventScroll: true });
  let top = node.getBoundingClientRect().top;
  if (input) {
    node.setSelectionRange(hit.start, hit.end);
    if (textarea) {
      const y = lineOffset(node, hit.start);
      node.scrollTop = Math.max(0, y - node.clientHeight / 2);
      top += y - node.scrollTop;
    }
  } else if (node.firstChild instanceof Text) {
    const range = document.createRange();
    range.setStart(node.firstChild, hit.start);
    range.setEnd(node.firstChild, hit.end);
    const selection = window.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    top = range.getBoundingClientRect().top;
  }

  const topbar = document.querySelector<HTMLElement>(".reading-topbar");
  const jumps = document.querySelector<HTMLElement>(".draft-mobile-jumps");
  const stickyBottom = topbar ? (parseFloat(getComputedStyle(topbar).top) || 0) + topbar.offsetHeight : 0;
  const visibleTop = stickyBottom + (jumps?.offsetHeight ?? 0);
  window.scrollBy({ top: top - Math.max(visibleTop + 12, (visibleTop + window.innerHeight) / 2), behavior: "instant" });
  return true;
}

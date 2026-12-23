export type SelectionSpan = { start: number; end: number };

export function isComposing(event: { isComposing?: boolean; keyCode?: number }, composing = false): boolean {
  // Some IMEs emit the confirmation key with isComposing already reset.
  return composing || event.isComposing === true || event.keyCode === 229;
}

export function readSelection(value: string, start: number, end: number) {
  return start < end ? { text: value.slice(start, end), span: { start, end } } : null;
}

/** Whether the text holds Markdown that reads badly as plain text: a table, a list or bold words. */
export const hasFormatting = (text: string) => /\*\*\S|^\s*\|.*\|/m.test(text) || /^\s*(?:[-*]|\d+[.)])\s+\S/m.test(text);

/** Where words selected in the formatted view stand in its Markdown; null unless there is exactly one place. */
export function sourceSpan(text: string, selected: string): SelectionSpan | null {
  const words = selected.match(/[\p{L}\p{M}\p{N}]+|[^\s\p{L}\p{M}\p{N}]/gu);
  if (!words) return null;
  const escaped = words.map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // Between two words the source may hold spaces, bold marks, table bars and list markers.
  const found = [...text.matchAll(new RegExp(escaped.join("(?:[\\s*|]|^\\s*(?:[-+]|\\d+[.)]|\\|?[-:| ]+\\|)\\s)*"), "gmu"))];
  if (found.length !== 1) return null;
  const start = found[0].index;
  return { start, end: start + found[0][0].length };
}

export function spliceRange(text: string, start: number, end: number, replacement: string): string {
  return text.slice(0, start) + replacement + text.slice(end);
}

/** In a completed proposal, everything outside the requested range must still match. */
export function replacementFor(before: string, after: string, { start, end }: SelectionSpan): string | null {
  const prefix = before.slice(0, start);
  const suffix = before.slice(end);
  if (after.length < prefix.length + suffix.length || !after.startsWith(prefix) || !after.endsWith(suffix)) return null;
  return after.slice(start, after.length - suffix.length);
}

/** Preserve whitespace and keep surrogate pairs together when trimming unchanged edges. */
export function changedText(before: string, after: string) {
  const a = Array.from(before);
  const b = Array.from(after);
  let start = 0;
  let aEnd = a.length;
  let bEnd = b.length;
  while (start < aEnd && start < bEnd && a[start] === b[start]) start++;
  while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--;
    bEnd--;
  }
  return { before: a.slice(start, aEnd).join(""), after: b.slice(start, bEnd).join("") };
}

export const MENU_GAP = 8;
type Viewport = { left: number; top: number; right: number; bottom: number };
type Anchor = { left: number; top: number; bottom: number };

export function menuPosition(viewport: Viewport, anchor: Anchor, width: number, height: number) {
  const minX = viewport.left + MENU_GAP;
  const minY = viewport.top + MENU_GAP;
  const maxX = Math.max(minX, viewport.right - MENU_GAP - width);
  const maxY = Math.max(minY, viewport.bottom - MENU_GAP - height);
  const above = anchor.top - MENU_GAP - height;
  const below = anchor.bottom + MENU_GAP;
  const top = above >= minY || below > maxY && anchor.top - minY >= viewport.bottom - anchor.bottom
    ? above
    : below;
  return {
    left: Math.min(maxX, Math.max(minX, anchor.left)),
    top: Math.min(maxY, Math.max(minY, top)),
  };
}

const MIRROR_STYLES = [
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontStretch", "fontVariant", "fontKerning",
  "fontFeatureSettings", "fontVariationSettings", "lineHeight", "letterSpacing",
  "wordSpacing", "textAlign", "textIndent", "textTransform", "direction", "tabSize",
  "whiteSpace", "overflowWrap", "wordBreak", "padding",
] as const;

/** A range in a mirror uses the textarea's layout and its UTF-16 offsets. */
export function selectionRects(input: HTMLTextAreaElement, mirror: HTMLDivElement, span: SelectionSpan): DOMRect[] {
  const style = getComputedStyle(input);
  for (const property of MIRROR_STYLES) mirror.style[property] = style[property];
  const rect = input.getBoundingClientRect();
  mirror.style.width = `${input.clientWidth}px`;
  mirror.style.left = `${rect.left + input.clientLeft - input.scrollLeft}px`;
  mirror.style.top = `${rect.top + input.clientTop - input.scrollTop}px`;
  // Keep a trailing line break laid out even when the selection ends at the end of the value.
  const content = document.createTextNode(`${input.value}\u200b`);
  mirror.replaceChildren(content);
  const range = document.createRange();
  range.setStart(content, span.start);
  range.setEnd(content, span.end);
  return Array.from(range.getClientRects());
}

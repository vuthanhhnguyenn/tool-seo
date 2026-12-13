// Underlines inside a part's text: findings that quote a passage, spec sentences to re-check, [CẦN BỔ SUNG] placeholders.

export type MarkKind = "block" | "advice" | "spec" | "missing";
export type InlineMark = { quote: string; kind: MarkKind };
export type Segment = { text: string; kind: MarkKind | null };

const RANK: Record<MarkKind, number> = { missing: 0, block: 1, spec: 2, advice: 3 };

/**
 * Cuts `text` into plain and marked pieces. Each quote is located by its first occurrence; a quote that
 * overlaps one already placed is dropped, and the stronger kind (missing, block, spec, advice) is placed first.
 */
export function markSegments(text: string, marks: InlineMark[]): Segment[] {
  const placed: { start: number; end: number; kind: MarkKind }[] = [];
  for (const mark of [...marks].sort((a, b) => RANK[a.kind] - RANK[b.kind])) {
    if (!mark.quote.trim()) continue;
    const start = text.indexOf(mark.quote);
    if (start < 0) continue;
    const end = start + mark.quote.length;
    if (placed.some((p) => start < p.end && end > p.start)) continue;
    placed.push({ start, end, kind: mark.kind });
  }
  placed.sort((a, b) => a.start - b.start);
  const out: Segment[] = [];
  let at = 0;
  for (const p of placed) {
    if (p.start > at) out.push({ text: text.slice(at, p.start), kind: null });
    out.push({ text: text.slice(p.start, p.end), kind: p.kind });
    at = p.end;
  }
  if (at < text.length) out.push({ text: text.slice(at), kind: null });
  return out;
}

import type { DraftDoc } from "@seo/shared";

export type Claim = DraftDoc["draft"]["claims"][number];

export type FixFinding = { ruleId: string; message: string; quote: string | null };

/** One AI rewrite of one part, based on the text it was given. */
export type Span = { start: number; end: number };
export type FixProposal = { text: string; claims: Claim[]; findings: FixFinding[]; before: string; edits?: (Span & { text: string })[] };

export function paragraphRange(text: string, start: number, end: number): Span {
  let left = 0;
  for (const match of text.matchAll(/\n\s*\n/g)) {
    if (match.index >= end) return { start: left, end: match.index };
    if (match.index + match[0].length <= start) left = match.index + match[0].length;
  }
  return { start: left, end: text.length };
}

/** Writer sends the full section. Compose only disjoint edits on the same source. */
export function mergeFix(previous: FixProposal | undefined, next: FixProposal, span: Span): FixProposal | null {
  const { before, text } = next;
  if (previous && (previous.before !== before || !previous.edits)) return null;
  const prefix = before.slice(0, span.start), suffix = before.slice(span.end);
  if (!text.startsWith(prefix) || !text.endsWith(suffix) || text.length <= prefix.length + suffix.length) return null;
  const edits = previous?.edits ?? [];
  if (edits.some(e => e.start < span.end && e.end > span.start)) return null;
  const combined = [...edits, { ...span, text: text.slice(prefix.length, text.length - suffix.length) }]
    .sort((a, b) => b.start - a.start);
  return {
    ...next, edits: combined, findings: [...(previous?.findings ?? []), ...next.findings],
    text: combined.reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), before),
  };
}

/** Section index → proposal; -1 is the sapo. */
export type FixProposals = Record<number, FixProposal>;

/** Keeps the proposal only while the part still holds the text the AI read. */
export function addProposal(all: FixProposals, index: number, proposal: FixProposal, currentText: string): FixProposals {
  if (currentText === proposal.before) return { ...all, [index]: proposal };
  return all;
}

export function dropProposal(all: FixProposals, index: number): FixProposals {
  const next = { ...all };
  delete next[index];
  return next;
}

// The keyword tracker beside the article: every keyword the outline handed out, how often the text uses it, and where to look.
import type { DraftDoc } from "@seo/shared";
import { occurrences, tokens } from "./seo-check";

export type KeywordKind = "main" | "secondary" | "term" | "longTail";
/** `part` is the block to jump to: the intro is -1, a section is its index. */
export type KeywordUsage = { keyword: string; kind: KeywordKind; count: number; part: number | null };

type Assigned = { secondary?: string[]; terms?: string[] };

const KIND_ORDER: KeywordKind[] = ["main", "secondary", "term", "longTail"];

/**
 * Usage of each keyword across intro, sections and FAQ. A keyword used somewhere jumps to its first use;
 * one not used yet jumps to the section it was assigned to (long-tail keywords have no section).
 */
export function keywordUsage(doc: DraftDoc, focus: string, assigned: Assigned[], longTail: string[]): KeywordUsage[] {
  const blocks = [
    { part: -1, text: doc.draft.intro },
    ...doc.draft.sections.map((s, i) => ({ part: i, text: s.text })),
    ...doc.faq.map((f) => ({ part: null, text: `${f.question} ${f.answer}` })),
  ].map((b) => ({ ...b, words: tokens(b.text) }));

  const seen = new Set<string>();
  const out: KeywordUsage[] = [];
  const add = (keyword: string, kind: KeywordKind, own: number | null) => {
    const phrase = tokens(keyword);
    const key = phrase.join(" ");
    if (!key || seen.has(key)) return;
    seen.add(key);
    const hits = blocks.map((b) => ({ part: b.part, n: occurrences(b.words, phrase) }));
    const count = hits.reduce((sum, h) => sum + h.n, 0);
    out.push({ keyword: keyword.trim(), kind, count, part: hits.find((h) => h.n > 0 && h.part !== null)?.part ?? own });
  };

  add(focus, "main", null);
  assigned.forEach((s, i) => (s.secondary ?? []).forEach((k) => add(k, "secondary", i)));
  assigned.forEach((s, i) => (s.terms ?? []).forEach((k) => add(k, "term", i)));
  longTail.forEach((k) => add(k, "longTail", null));
  return out.sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
}

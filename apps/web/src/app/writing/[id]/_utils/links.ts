import type { DraftDoc, DraftLink, LinkSuggestion } from "@seo/shared";

/** Text of the intro (-1) and of every section, the places a link anchor can sit. */
export function textsOf(doc: { draft: { intro: string; sections: { text: string }[] } }): Record<number, string> {
  return { [-1]: doc.draft.intro, ...Object.fromEntries(doc.draft.sections.map((s, i) => [i, s.text])) };
}

/** A legacy anchor must be unique; a positioned anchor may move only with its exact sentence context. */
export function isStale(link: DraftLink, texts: Record<number, string>): boolean {
  const text = texts[link.sectionIndex] ?? "";
  if (link.start !== undefined && link.end !== undefined && text.slice(link.start, link.end) === link.anchor) {
    return !!link.quote && !text.includes(link.quote);
  }
  if (link.quote && link.quote.includes(link.anchor)) {
    return text.indexOf(link.quote) < 0 || text.indexOf(link.quote, text.indexOf(link.quote) + 1) >= 0;
  }
  const first = text.indexOf(link.anchor);
  return first < 0 || text.indexOf(link.anchor, first + 1) >= 0;
}

/** Adds the suggestion unless that page is already linked. */
export function acceptSuggestion(links: DraftLink[], s: LinkSuggestion): DraftLink[] {
  if (links.some((l) => l.url === s.url)) return links;
  return [...links, {
    sectionIndex: s.sectionIndex,
    ...(s.sectionId ? { sectionId: s.sectionId } : {}),
    targetId: s.targetId,
    title: s.title,
    anchor: s.anchor,
    quote: s.quote,
    start: s.start,
    end: s.end,
    versionId: s.versionId,
    url: s.url,
    kind: s.kind,
  }];
}

export const removeLink = (links: DraftLink[], index: number): DraftLink[] => links.filter((_, i) => i !== index);

/** Stored suggestions of the current version that are not already accepted (same page, anchor and section). */
export function freshSuggestions(doc: DraftDoc, draftVersionId: number | null): LinkSuggestion[] {
  const stored = doc.linkSuggestions;
  if (!stored || draftVersionId === null || stored.versionId !== draftVersionId) return [];
  return stored.suggestions.filter((s) => !doc.links.some(
    (l) => l.url === s.url && l.anchor === s.anchor && l.sectionIndex === s.sectionIndex,
  ));
}

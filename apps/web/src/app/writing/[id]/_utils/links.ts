import type { DraftLink, LinkSuggestion } from "@seo/shared";

/** Text of the intro (-1) and of every section, the places a link anchor can sit. */
export function textsOf(doc: { draft: { intro: string; sections: { text: string }[] } }): Record<number, string> {
  return { [-1]: doc.draft.intro, ...Object.fromEntries(doc.draft.sections.map((s, i) => [i, s.text])) };
}

/** The anchor was edited away: the link is no longer written in its section, so it is not exported. */
export const isStale = (link: DraftLink, texts: Record<number, string>) => !(texts[link.sectionIndex] ?? "").includes(link.anchor);

/** Adds the suggestion unless that page is already linked. */
export function acceptSuggestion(links: DraftLink[], s: LinkSuggestion): DraftLink[] {
  if (links.some((l) => l.url === s.url)) return links;
  return [...links, { sectionIndex: s.sectionIndex, anchor: s.anchor, url: s.url, kind: s.kind }];
}

export const removeLink = (links: DraftLink[], index: number): DraftLink[] => links.filter((_, i) => i !== index);

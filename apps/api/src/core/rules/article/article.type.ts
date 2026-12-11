import type { DraftLink } from '@seo/shared';
import { sentences } from '../text/normalize';

export type ArticleSection = {
  heading: string;
  level: 2 | 3;
  text: string;
  /** Legacy: drafts saved before v2 cited sources per section; accepted, unread. */
  sourceIds?: string[];
};

export type ArticleDraft = {
  title: string;
  h1?: string;
  meta: string;
  slug: string;
  focusKeyword: string;
  /** heading -> secondary keywords assigned to that section */
  secondary: Record<string, string[]>;
  intro: string;
  sections: ArticleSection[];
  /** Legacy: drafts saved before v2 carried cited sentences; accepted, unread. */
  claims?: { sentence: string; sourceId: string }[];
};

/** Links whose anchor is still written in its section (-1 is the intro); an edited-away anchor drops its link. */
export function liveLinks(a: ArticleDraft, links: DraftLink[]): DraftLink[] {
  return links.filter((l) => {
    const text =
      l.sectionIndex === -1 ? a.intro : a.sections[l.sectionIndex]?.text;
    return text !== undefined && text.includes(l.anchor);
  });
}

/** Paragraphs of the whole article, intro first. Paragraphs are separated by blank lines. */
export function paragraphs(a: ArticleDraft): string[] {
  return [a.intro, ...a.sections.map((s) => s.text)]
    .flatMap((t) => t.split(/\n\s*\n/))
    .map((p) => p.trim())
    .filter(Boolean);
}

export const fullText = (a: ArticleDraft): string => paragraphs(a).join('\n\n');

/** Every sentence with the part it belongs to (WR-63): the intro first, then the sections. */
export function partSentences(
  a: ArticleDraft,
): { heading: string; text: string }[] {
  return [
    { heading: 'mở bài', text: a.intro },
    ...a.sections.map((s) => ({ heading: s.heading, text: s.text })),
  ]
    .flatMap((p) =>
      sentences(p.text).map((text) => ({ heading: p.heading, text })),
    )
    .filter((s) => s.text.trim().length > 0);
}

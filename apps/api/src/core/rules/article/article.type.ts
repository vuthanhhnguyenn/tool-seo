export type ArticleSection = {
  heading: string;
  level: 2 | 3;
  text: string;
  sourceIds: string[];
};

export type ArticleDraft = {
  title: string;
  meta: string;
  slug: string;
  focusKeyword: string;
  /** heading -> secondary keywords assigned to that section */
  secondary: Record<string, string[]>;
  intro: string;
  sections: ArticleSection[];
  /** every factual sentence with the source it comes from (WR-22) */
  claims?: { sentence: string; sourceId: string }[];
};

/** Paragraphs of the whole article, intro first. Paragraphs are separated by blank lines. */
export function paragraphs(a: ArticleDraft): string[] {
  return [a.intro, ...a.sections.map((s) => s.text)]
    .flatMap((t) => t.split(/\n\s*\n/))
    .map((p) => p.trim())
    .filter(Boolean);
}

export const fullText = (a: ArticleDraft): string => paragraphs(a).join('\n\n');

/** Intro and sections with the source ids each may use; the intro may use any source of the outline. */
export function parts(
  a: ArticleDraft,
  outline: { sections: { heading: string; sourceIds: string[] }[] },
): { heading: string; text: string; sourceIds: string[] }[] {
  const key = (s: string) => s.normalize('NFC').trim().toLowerCase();
  const intro = {
    heading: 'mở bài',
    text: a.intro,
    sourceIds: outline.sections.flatMap((s) => s.sourceIds),
  };
  return [
    intro,
    ...a.sections.map((s) => ({
      heading: s.heading,
      text: s.text,
      sourceIds:
        outline.sections.find((o) => key(o.heading) === key(s.heading))
          ?.sourceIds ?? [],
    })),
  ].filter((p) => p.text.trim());
}

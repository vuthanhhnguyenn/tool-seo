import type {
  ReadingSource,
  ReadingSynthesis,
  ReadingTopic,
} from '@seo/shared';

// Checks on what the AI says it read. Code decides these, not the AI.

/** Standards bodies, governments, universities: pages an article may point its readers to. */
export function isAuthoritative(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase();
  // Anyone can write there.
  if (/(?:^|\.)(?:wikipedia|wikimedia|wiktionary|archive)\.org$/.test(host))
    return false;
  return (
    /(?:^|\.)(?:gov|edu|ac)(?:\.[a-z]{2})?$/.test(host) ||
    /\.(?:org|int)$/.test(host) ||
    /(?:^|\.)(?:europa\.eu|sciencedirect\.com|springer\.com|nature\.com|mdpi\.com|wiley\.com|tandfonline\.com|bsigroup\.com)$/.test(
      host,
    )
  );
}

const flat = (text: string) =>
  text
    .normalize('NFC')
    .toLowerCase()
    .replace(/[“”„]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[^\p{L}\p{N}%.,/"'-]+/gu, ' ')
    .trim();
/** 1,200 and 1.200 are the same figure written in two languages. */
const figures = (text: string) =>
  (text.match(/\d+(?:[.,]\d+)*/g) ?? []).map((n) => n.replace(/[.,]/g, ''));

/** Keeps a fact only when its quote is really on the page and its figures are in that quote. */
export function verifiedFacts(
  facts: { text: string; quote: string }[],
  pageText: string,
): { text: string; quote: string }[] {
  const page = flat(pageText);
  return facts.filter(({ text, quote }) => {
    const found = flat(quote);
    if (found.length < 12 || !page.includes(found)) return false;
    const known = new Set(figures(quote));
    return figures(text).every((n) => known.has(n));
  });
}

/** Official pages first, but never all the places: guides explain what a standard only lists. */
export function pickForeign<T extends { url: string }>(
  found: T[],
  max: number,
): T[] {
  const official = found
    .filter((f) => isAuthoritative(f.url))
    .slice(0, Math.ceil(max / 2));
  return [...official, ...found.filter((f) => !official.includes(f))].slice(
    0,
    max,
  );
}

/** Something new counts only when a foreign or official page said it, and every figure in it is on those pages. */
export function groundedUpdates(
  topics: ReadingTopic[],
  pages: (ReadingSource & { text: string })[],
): ReadingTopic[] {
  return topics.filter(({ topic, detail, sourceUrls }) => {
    const from = pages.filter((p) => sourceUrls.includes(p.url));
    if (!from.some((p) => p.origin === 'foreign' || p.authoritative))
      return false;
    const known = new Set(
      from.flatMap((p) =>
        figures(`${p.title} ${p.publishedAt?.replaceAll('-', ' ')} ${p.text}`),
      ),
    );
    return figures(`${topic} ${detail}`).every((n) => known.has(n));
  });
}

/** What the pages said, listed page by page: used when the AI could not sum them up, so the reading is never lost. */
export function plainSynthesis(
  keyword: string,
  pages: ReadingSource[],
): ReadingSynthesis {
  const topics = (origin: ReadingSource['origin'], max: number) =>
    pages
      .filter((p) => p.origin === origin && p.points.length > 0)
      .slice(0, max)
      .map((p) => ({
        topic: p.title ?? p.domain,
        detail: p.points.slice(0, 6).join('; '),
        sourceUrls: [p.url],
      }));
  return {
    searchNeed: `Tìm hiểu về ${keyword}`,
    mustHave: topics('vn', 12),
    opportunities: topics('foreign', 8),
    updates: [],
    questions: [...new Set(pages.flatMap((p) => p.questions))].slice(0, 10),
    terms: [],
    conclusion: [],
  };
}

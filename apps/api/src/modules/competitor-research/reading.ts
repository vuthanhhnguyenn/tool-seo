// Checks on what the AI says it read. Code decides these, not the AI.

/** Standards bodies, governments, universities: pages an article may point its readers to. */
export function isAuthoritative(url: string): boolean {
  const host = new URL(url).hostname.toLowerCase();
  return (
    /(?:^|\.)(?:gov|edu|ac)(?:\.[a-z]{2})?$/.test(host) ||
    /\.(?:org|int)$/.test(host) ||
    /(?:^|\.)(?:europa\.eu|astm\.org|sciencedirect\.com|springer\.com)$/.test(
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

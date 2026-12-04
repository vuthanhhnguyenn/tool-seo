/** Same page, same string: no protocol, www, query, hash or trailing slash. */
export function normalizeUrl(u: string): string {
  try {
    const url = new URL(u);
    return (
      url.hostname.toLowerCase().replace(/^www\./, '') +
      url.pathname.replace(/\/+$/, '')
    );
  } catch {
    return u;
  }
}

const top = (urls: string[]) =>
  [...new Set(urls.map(normalizeUrl))].slice(0, 10);

/** Number of pages shared by the top 10 of two result lists. */
export function overlap(a: string[], b: string[]): number {
  const other = new Set(top(b));
  return top(a).filter((u) => other.has(u)).length;
}

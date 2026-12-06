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

/**
 * Marketplaces, social networks and video sites rank for almost any product word,
 * so they make unrelated keywords look alike. Clustering leaves them out.
 */
const NOISE = [
  'shopee.vn',
  'lazada.vn',
  'tiki.vn',
  'sendo.vn',
  'chotot.com',
  'facebook.com',
  'fb.com',
  'instagram.com',
  'tiktok.com',
  'youtube.com',
  'zalo.me',
  'twitter.com',
  'x.com',
  'pinterest.com',
  'threads.net',
];

export function isMarketplaceOrSocial(url: string): boolean {
  const host = normalizeUrl(url).split('/')[0];
  return NOISE.some((d) => host === d || host.endsWith(`.${d}`));
}

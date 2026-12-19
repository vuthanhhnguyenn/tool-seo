/** Lower case without accents, split into words. */
export const tokens = (s: string): string[] =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

/** Existing posts whose title holds every word of the query: a warning against writing the same article twice. */
export function matchPosts(
  posts: { title: string; url: string }[],
  query: string,
): { title: string; url: string }[] {
  const wanted = tokens(query);
  if (wanted.length === 0) return [];
  return posts
    .filter((p) => {
      const found = new Set(tokens(p.title));
      return wanted.every((w) => found.has(w));
    })
    .slice(0, 10);
}

import { tokens } from './match-posts';
import type { SitePost } from './woo';

const COMMON_WORDS = new Set(
  'mua gia bao nhieu cach chon la gi cho va cua theo loai nao tot re o dau ban'.split(
    ' ',
  ),
);

/** "Where to buy in …" pages: their headings are about a place, not about the product. */
const PLACE_PAGE = /(?:^| )(?:dia chi|uy tin|tai|tphcm|hcm)(?: |$)/;
/** Two capitalised words in a row: Hà Nội, Thanh Oai, Bắc Từ Liêm. */
const PLACE_NAME = /\p{Lu}\p{Ll}+ \p{Lu}\p{Ll}+/u;

const folded = (text: string) => tokens(text).join(' ');
const holds = (text: string, phrase: string) =>
  ` ${text} `.includes(` ${phrase} `);

/**
 * Published articles about the same product, best sample first. A Vietnamese product name starts
 * with its noun, so the first two words must stand together in the title, and the article must have
 * a heading that opens with them: "Ống giấy cuộn màng PE" is about paper tubes, not about màng PE.
 */
export function matchOutlines(
  posts: (SitePost & { type: 'post' | 'page' })[],
  query: string,
  limit = 4,
) {
  const words = [...new Set(tokens(query))];
  const specific = words.filter((word) => !COMMON_WORDS.has(word));
  const wanted = specific.length ? specific : words;
  if (!wanted.length) return [];
  const pairs =
    wanted.length > 1
      ? wanted.slice(1).map((word, i) => `${wanted[i]} ${word}`)
      : wanted;

  return posts
    .flatMap(({ id, type, title, url, headings = [] }) => {
      const name = folded(title);
      const own = headings.filter(({ text }) =>
        `${folded(text)} `.startsWith(`${pairs[0]} `),
      ).length;
      if (
        type !== 'post' ||
        headings.filter(({ level }) => level === 2).length < 3 ||
        !holds(name, pairs[0]) ||
        own === 0 ||
        PLACE_PAGE.test(name) ||
        PLACE_NAME.test(title)
      ) {
        return [];
      }
      const score = pairs.filter((pair) => holds(name, pair)).length;
      const hasH3 = headings.some(({ level }) => level === 3);
      return [
        { id, score, own: Math.min(own, 3), hasH3, title, url, headings },
      ];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.own - a.own ||
        Number(b.hasH3) - Number(a.hasH3) ||
        b.id - a.id,
    )
    .slice(0, limit)
    .map(({ title, url, headings }) => ({ title, url, headings }));
}

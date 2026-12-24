import { z } from 'zod';

const Fixes = z.array(z.object({ cu: z.string(), moi: z.string() })).max(40);
const VALUE =
  /(?<![\p{L}\d.,])(\d+(?:[.,]\d+)*)(?:\s*(?:-|–|đến)\s*(\d+(?:[.,]\d+)*))?\s*(kg|gsm|mic|micron|µm|mm|cm|m|%|lớp|vòng|đồng|vnđ|đ|₫)(?![\p{L}\d])/giu;
const NUMBER = /\d+(?:[.,]\d+)*/g;
const LINK = /\]\(([^)]*)\)/g;
const PLACEHOLDER = /\[CẦN BỔ SUNG[^\]]*\]/gi;

/** "12.000" is twelve thousand, "1,5" and "1.5" are one and a half. */
const plain = (number: string) =>
  number.replace(/[.,](?=\d{3}(?:\D|$))/g, '').replace(/,/g, '.');

/**
 * Measures in the text whose number the product data never mentions.
 * Units are not compared: size tables on the product pages carry them in the column title.
 */
export function unsupported(text: string, source: string): string[] {
  const known = new Set((source.match(NUMBER) ?? []).map(plain));
  const out = new Set<string>();
  for (const [raw, first, second] of text.normalize('NFC').matchAll(VALUE))
    if ([first, second].some((n) => n && !known.has(plain(n)))) out.add(raw);
  return [...out];
}

const same = (pattern: RegExp, a: string, b: string) =>
  JSON.stringify(a.match(pattern)) === JSON.stringify(b.match(pattern));

/** Applies the corrections that change one place, keep links and notes, and bring no number of their own. */
export function applyFixes(
  article: string,
  answer: string,
  source: string,
): { text: string; count: number } {
  let text = article;
  let count = 0;
  for (const { cu, moi } of readFixes(answer)) {
    const [from, to] = [cu.trim(), moi.trim()];
    if (!from || !to || from === to || /\n/.test(from + to)) continue;
    if (text.split(from).length !== 2) continue;
    if (from.split('|').length !== to.split('|').length) continue;
    if (!same(LINK, from, to) || !same(PLACEHOLDER, from, to)) continue;
    if (unsupported(to, `${source}\n${from}`).length > 0) continue;
    text = text.replace(from, () => to);
    count += 1;
  }
  return { text, count };
}

function readFixes(answer: string) {
  try {
    const json = answer.slice(answer.indexOf('['), answer.lastIndexOf(']') + 1);
    return Fixes.parse(JSON.parse(json));
  } catch {
    return [];
  }
}

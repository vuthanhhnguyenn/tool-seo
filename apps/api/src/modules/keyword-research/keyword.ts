import type { KeywordSource } from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';

/** Two spellings with the same key are one keyword. */
export const normKey = (s: string): string =>
  deaccent(s).trim().replace(/\s+/g, ' ');

/** Value of the {{san_pham_moi}} prompt var; the prompt file says what each value means. */
export const newProductFlag = (on: boolean): string => (on ? 'bật' : 'tắt');

const STRENGTH: Record<KeywordSource, number> = {
  seed: 3,
  ads: 2,
  paa: 2,
  suggest: 2,
  related: 1,
  ai: 0,
};
const accented = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim() !== normKey(s);

/** One entry per key: the stronger source wins, then the spelling with accents. */
export function dedupe<T extends { text: string; source: KeywordSource }>(
  items: T[],
): T[] {
  const better = (a: T, b: T) =>
    STRENGTH[a.source] !== STRENGTH[b.source]
      ? STRENGTH[a.source] > STRENGTH[b.source]
      : accented(a.text) && !accented(b.text);
  const byKey = new Map<string, T>();
  for (const item of items) {
    const key = normKey(item.text);
    const held = byKey.get(key);
    if (key && (!held || better(item, held))) byKey.set(key, item);
  }
  return [...byKey.values()];
}

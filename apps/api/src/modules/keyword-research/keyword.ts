import type { KeywordSource } from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';
import { normalizeNumbers } from '../../core/rules/text/normalize';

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

const spelt = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

const MATERIALS = new Set([
  'alu',
  'bopp',
  'cpp',
  'eva',
  'hdpe',
  'kraft',
  'ldpe',
  'lldpe',
  'nylon',
  'opp',
  'pa',
  'pe',
  'pet',
  'pp',
  'ps',
  'pvc',
]);
const MEASUREMENT_WORDS = new Set([
  'bo',
  'chai',
  'cai',
  'cm',
  'cuon',
  'dm',
  'g',
  'goi',
  'gr',
  'kg',
  'km',
  'l',
  'layer',
  'lo',
  'lop',
  'ly',
  'm',
  'm2',
  'mg',
  'mic',
  'micron',
  'ml',
  'mm',
  'pa',
  'phien',
  'roll',
  'set',
  'tam',
  'thung',
  'um',
  'v',
  'w',
  'x',
  '%',
]);

function protectedMaterials(s: string): string[] {
  return normKey(s)
    .split(/\s+/)
    .map((word) => word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((word) => MATERIALS.has(word))
    .sort();
}

function protectedMeasurements(s: string): string[] {
  const text = normKey(s);
  const labeled = [
    ...text.matchAll(/(\d+(?:[.,]\d+)*)(?:\s*([a-z0-9%]+))?/gu),
  ]
    .filter((match) => MEASUREMENT_WORDS.has(match[2] ?? ''))
    .map(
      (match) => `${normalizeNumbers(match[1])[0] ?? match[1]}:${match[2]}`,
    );
  return [...new Set([...normalizeNumbers(text), ...labeled])].sort();
}

/** `better` is `worse` with marks the latter leaves out ("đà nẵng" over "da nang"). */
export function addsMarks(better: string, worse: string): boolean {
  const a = [...spelt(better)];
  const b = [...spelt(worse)];
  return (
    a.length === b.length &&
    a.join('') !== b.join('') &&
    a.every((c, i) => b[i] === c || b[i] === deaccent(c))
  );
}

function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    row = next;
  }
  return row[b.length];
}

/**
 * The AI's corrected spelling, only when it is a small fix: accents, spacing or
 * up to two letters, never other numbers and never a rewrite.
 */
export function spellingFix(text: string, suggested: string): string | null {
  const to = spelt(suggested);
  if (!to || to === spelt(text)) return null;
  const a = normKey(text);
  const b = normKey(to);
  const digits = (s: string) => s.replace(/\D/g, '');
  if (
    digits(a) !== digits(b) ||
    protectedMeasurements(a).join('|') !== protectedMeasurements(b).join('|') ||
    protectedMaterials(a).join('|') !== protectedMaterials(b).join('|')
  )
    return null;
  const sameLetters = a.replace(/ /g, '') === b.replace(/ /g, '');
  const sameShape = a.split(' ').length === b.split(' ').length;
  return sameLetters || (sameShape && distance(a, b) <= 2) ? to : null;
}

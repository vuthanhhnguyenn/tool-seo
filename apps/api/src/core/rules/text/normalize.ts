// Vietnamese text helpers. Every code check runs on text passed through these first.

export const nfc = (s: string): string => s.normalize('NFC');

const EDGE_PUNCT = /^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu;

/** "Từ" = whitespace-separated syllable, surrounding punctuation removed. */
export function words(s: string): string[] {
  return nfc(s)
    .split(/\s+/)
    .map((w) => w.replace(EDGE_PUNCT, ''))
    .filter(Boolean);
}

/** Splits after . ! ? … when followed by whitespace or end; a dot between digits is not a boundary. */
export function sentences(s: string): string[] {
  return nfc(s)
    .split(/(?<=[.!?…])(?<!\d\.(?=\d))\s+/u)
    .map((x) => x.trim())
    .filter((x) => /[\p{L}\p{N}]/u.test(x));
}

const UNIT_ALIASES: [RegExp, string][] = [
  [/^(micron|micromet|micrômet|µm|μm|um)$/iu, 'µm'],
];

function canonicalUnit(unit: string): string {
  for (const [re, canon] of UNIT_ALIASES) if (re.test(unit)) return canon;
  return unit.toLowerCase();
}

/** Every number (with its unit, if any) in canonical form: "0,5 mm" -> "0.5mm", "1.000" -> "1000". */
export function normalizeNumbers(s: string): string[] {
  const out: string[] = [];
  // Only listed units: any other short word after a number ("12 hay") is just a word.
  const re =
    /(\d+(?:[.,]\d+)*)(?:\s*(micron|micromet|micrômet|µm|μm|um|mic|mm|cm|dm|m2|km|m|kg|gr|mg|g|ml|l|%|k|w|v|h)(?![\p{L}]))?/giu;
  const text = nfc(s);
  for (const m of text.matchAll(re)) {
    let n = m[1];
    if (/^\d{1,3}(\.\d{3})+$/.test(n)) n = n.replace(/\./g, '');
    else n = n.replace(',', '.');
    // In a size written AxBxC the unit belongs to the whole size, and is often left out.
    const inSize = /\d\s*[x×*]\s*$/i.test(text.slice(0, m.index));
    out.push(m[2] && !inSize ? n + canonicalUnit(m[2]) : n);
  }
  return out;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word, case-insensitive, NFC match of a phrase inside text. */
export function containsPhrase(text: string, phrase: string): boolean {
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])${escape(nfc(phrase).toLowerCase())}(?![\\p{L}\\p{N}])`,
    'u',
  );
  return re.test(nfc(text).toLowerCase());
}

/** All whole-word occurrences of a phrase, with their index in the NFC lower-cased text. */
export function findPhrase(text: string, phrase: string): number[] {
  const re = new RegExp(
    `(?<![\\p{L}\\p{N}])${escape(nfc(phrase).toLowerCase())}(?![\\p{L}\\p{N}])`,
    'gu',
  );
  return [...nfc(text).toLowerCase().matchAll(re)].map((m) => m.index ?? 0);
}

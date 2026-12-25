// Finds a mistyped word in a keyword by what the pages about it write: "phần mền" is a real pair of syllables, but nobody writes it.

const words = (text: string) => text.normalize("NFC").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const bare = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d");

/** One letter added, dropped or changed at most. */
function near(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let i = 0;
  while (i < short.length && short[i] === long[i]) i++;
  return short.slice(short.length === long.length ? i + 1 : i) === long.slice(i + 1);
}

const MIN_TIMES = 4;
const MIN_TEXTS = 2;

/**
 * The keyword with its typing errors put right, or null when nothing looks wrong. `texts` are separate pages or sections about the
 * same subject. A pair of words that no text has, while one a letter away stands in many of them, was mistyped.
 */
export function suggestSpelling(keyword: string, texts: string[]): string | null {
  const pairs = new Map<string, { first: string; second: string; times: number; texts: Set<number> }>();
  texts.forEach((text, at) => {
    const list = words(text);
    for (let i = 0; i + 1 < list.length; i++) {
      const key = `${list[i]} ${list[i + 1]}`;
      const pair = pairs.get(key) ?? { first: list[i], second: list[i + 1], times: 0, texts: new Set<number>() };
      pair.times++;
      pair.texts.add(at);
      pairs.set(key, pair);
    }
  });
  const typed = keyword.normalize("NFC").trim().split(/\s+/);
  const fixed = typed.map((word) => word.toLowerCase());
  const letters = (word: string) => /^\p{L}{2,}$/u.test(word);
  for (let i = 0; i + 1 < fixed.length; i++) {
    const [a, b] = [fixed[i], fixed[i + 1]];
    if (!letters(a) || !letters(b) || pairs.has(`${a} ${b}`)) continue;
    const best = [...pairs.values()]
      .filter((p) => p.times >= MIN_TIMES && p.texts.size >= MIN_TEXTS)
      // One word may be off by a letter; both may only lack their accents.
      .filter((p) => (p.first === a && near(bare(p.second), bare(b))) || (p.second === b && near(bare(p.first), bare(a)))
        || (bare(p.first) === bare(a) && bare(p.second) === bare(b)))
      .sort((x, y) => y.times - x.times)[0];
    if (best) [fixed[i], fixed[i + 1]] = [best.first, best.second];
  }
  const out = fixed.map((word, i) => {
    if (word === typed[i].toLowerCase()) return typed[i];
    return typed[i][0] === typed[i][0].toUpperCase() ? word[0].toUpperCase() + word.slice(1) : word;
  }).join(" ");
  return out === typed.join(" ") ? null : out;
}

export type Change = { kind: "same" | "add" | "del"; text: string };

const MAX_WORDS = 4000;

// A line break counts as a word, so the shape of the text survives.
const tokens = (text: string): string[] => text.match(/\n|[^\s]+/g) ?? [];

/** Word-level longest common subsequence. Very long texts are shown as replaced. */
export function wordDiff(before: string, after: string): Change[] {
  const a = tokens(before);
  const b = tokens(after);
  if (a.length > MAX_WORDS || b.length > MAX_WORDS) {
    return [
      { kind: "del", text: before },
      { kind: "add", text: after },
    ];
  }
  // length[i][j] = common words of a[i..] and b[j..]
  const length = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) length[i][j] = a[i] === b[j] ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);

  const out: Change[] = [];
  const push = (kind: Change["kind"], word: string) => {
    const last = out.at(-1);
    if (last?.kind === kind) last.text += ` ${word}`;
    else out.push({ kind, text: word });
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push("same", a[i]);
      i++;
      j++;
    } else if (i < a.length && (j === b.length || length[i + 1][j] >= length[i][j + 1])) {
      push("del", a[i++]);
    } else {
      push("add", b[j++]);
    }
  }
  return out;
}

/** Remembers what a pure function gave for each text; the same titles are matched thousands of times in one run. */
export function memoByText<T>(
  fn: (text: string) => T,
  max = 5000,
): (text: string) => T {
  const known = new Map<string, T>();
  return (text) => {
    const hit = known.get(text);
    if (hit !== undefined) return hit;
    if (known.size >= max) known.clear();
    const value = fn(text);
    known.set(text, value);
    return value;
  };
}

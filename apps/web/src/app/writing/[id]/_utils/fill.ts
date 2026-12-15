export function sentenceAround(text: string, quote: string, at = text.indexOf(quote)): string {
  if (at < 0 || text.slice(at, at + quote.length) !== quote) return quote;
  const start = text.lastIndexOf("\n", at - 1) + 1;
  const end = text.indexOf("\n", at + quote.length);
  const line = text.slice(start, end < 0 ? undefined : end);
  if (/^\s*(?:\||[-*+]\s|\d+\.\s)/.test(line)) return line.trim();
  const relative = at - start;
  const breaks = [...line.matchAll(/[.!?]\s+/g)].filter((m) =>
    m.index < relative || m.index >= relative + quote.length);
  const left = breaks.filter(m => m.index < relative).at(-1);
  const right = breaks.find(m => m.index >= relative + quote.length);
  return line.slice(left ? left.index + left[0].length : 0, right ? right.index + 1 : undefined).trim();
}

export function factLine(placeholder: string, info: string): string {
  const label = placeholder.replace(/^\[CẦN BỔ SUNG:\s*|\]$/gi, "").replace(/\s+/g, " ").trim();
  return "- " + label + ": " + info.trim().replace(/\s*\r?\n\s*/g, " ");
}

export function appendFact(facts: string, line: string): string | null {
  if (facts.split(/\r?\n/).includes(line)) return facts;
  const next = [facts.trimEnd(), line].filter(Boolean).join("\n\n");
  return Array.from(next).length <= 2000 ? next : null;
}

export function samePlaceholders(texts: Record<number, string>, placeholder: string, except: number): number[] {
  return Object.entries(texts).filter(([index, text]) => Number(index) !== except && text.includes(placeholder))
    .map(([index]) => Number(index));
}

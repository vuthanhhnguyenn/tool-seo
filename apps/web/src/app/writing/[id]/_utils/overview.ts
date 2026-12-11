import type { RuleReportDto, Skip } from "@seo/shared";
import { openBlocking } from "./draft-stream";
import type { SeoItem } from "./seo-check";

/** The numbers of the overview card: onpage checks passed, words against the plan, blocking findings and advice. */
export function overviewMetrics(input: { items: SeoItem[]; report: RuleReportDto | null; skips: Skip[]; words: number; plannedWords: number }) {
  const { items, report, skips, words, plannedWords } = input;
  const passed = items.filter((i) => i.ok).length;
  return {
    passed,
    total: items.length,
    words,
    plannedWords,
    // Within a fifth of the plan counts as on target; the writer is told about 70% to 130% in the prompt.
    wordsTone: plannedWords === 0 ? "ok" : Math.abs(words - plannedWords) / plannedWords <= 0.2 ? "ok" : "off",
    blockers: openBlocking(report, skips).length,
    advice: (report?.findings ?? []).filter((f) => f.level === "W").length,
  } as const;
}

/** Findings that quote a passage, counted for the part (intro is -1) whose text holds the quote. */
export function countByPart(report: RuleReportDto | null, texts: Record<number, string>): Record<number, { blockers: number; advice: number }> {
  const out: Record<number, { blockers: number; advice: number }> = {};
  for (const f of report?.findings ?? []) {
    const quote = f.quote?.trim();
    if (!quote) continue;
    const index = Object.keys(texts).map(Number).find((i) => texts[i].includes(quote));
    if (index === undefined) continue;
    const slot = (out[index] ??= { blockers: 0, advice: 0 });
    if (f.level === "W") slot.advice++;
    else slot.blockers++;
  }
  return out;
}

/** The score on the article's gauge: share of onpage checks passed, 0 to 100, and its colour band. */
export function onpageScore(passed: number, total: number): { score: number; tone: "high" | "moderate" | "low" } {
  const score = total === 0 ? 0 : Math.round((passed / total) * 100);
  return { score, tone: score >= 80 ? "high" : score >= 50 ? "moderate" : "low" };
}

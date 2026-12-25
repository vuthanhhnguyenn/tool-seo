// What a person must look at before approving: errors that block, facts still missing, numbers to compare.
import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { openBlocking } from "./draft-stream";

/** Claims only a person can confirm: a specification, a percentage, a standard or legal document, a study. */
const CHECKED: Record<string, string> = { "WR-62": "số liệu", "WR-85": "số liệu", "WR-92": "quy chuẩn", "WR-29": "nghiên cứu được nhắc tới" };
/** Said by the rule when none of the pages that were read carries the claim. */
const NO_SOURCE = "chưa thấy trong nguồn";
const MISSING_RULE = "WR-24";

export type ReviewPoint = { kind: "fix" | "missing" | "check"; title: string; quote: string | null; finding: FindingDto };

/** The number inside `… : "0.06mm"` is what the reader compares. */
const values = (message: string) => [...message.matchAll(/"([^"]+)"/g)].map((m) => m[1]).join(", ");

/** A quote as the reader sees it on the page: no bold marks, list dashes or heading signs. */
export const plainQuote = (quote: string) => quote.replace(/\*\*|__|`/g, "").replace(/^\s*(?:[-*+]|#{1,6}|\d+\.)\s+/, "").trim();

export function reviewPoints(report: RuleReportDto | null, skips: Skip[]): ReviewPoint[] {
  const blocking = openBlocking(report, skips).map((finding): ReviewPoint => (finding.ruleId === MISSING_RULE
    ? { kind: "missing", title: "Điền thông tin còn thiếu", quote: finding.quote ?? null, finding }
    : { kind: "fix", title: finding.message, quote: finding.quote ?? null, finding }));
  // One row per sentence: a sentence can hold a size, a percentage and a standard at once.
  const rows = new Map<string, FindingDto[]>();
  for (const finding of report?.findings ?? []) {
    const { ruleId, quote } = finding;
    if (!(ruleId in CHECKED) || finding.level === "H" || !quote || skips.some((skip) => skip.ruleId === ruleId && skip.quote === quote)) continue;
    rows.set(quote, [...(rows.get(quote) ?? []), finding]);
  }
  const checks = [...rows].map(([quote, findings]) => {
    const unsourced = findings.some((f) => f.message.includes(NO_SOURCE));
    const kinds = [...new Set(findings.map((f) => CHECKED[f.ruleId]))].join(" và ");
    const found = [...new Set(findings.map((f) => values(f.message)).filter(Boolean))].join(", ");
    const title = `${unsourced ? "Chưa thấy nguồn cho" : "Kiểm lại"} ${kinds}${found ? ` ${found}` : ""}`;
    return { unsourced, point: { kind: "check", title, quote, finding: findings[0] } satisfies ReviewPoint };
  });
  return [...blocking, ...checks.filter((c) => c.unsourced).map((c) => c.point), ...checks.filter((c) => !c.unsourced).map((c) => c.point)];
}

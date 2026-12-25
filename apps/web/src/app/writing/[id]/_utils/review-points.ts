// What a person must look at before approving: errors that block, facts still missing, numbers to compare.
import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { openBlocking } from "./draft-stream";

/** A sentence with a specification the catalog does not confirm. */
const SPEC_RULE = "WR-62";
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
  const seen = new Set<string>();
  const checks = (report?.findings ?? []).flatMap((finding): ReviewPoint[] => {
    if (finding.ruleId !== SPEC_RULE || !finding.quote || seen.has(finding.quote)) return [];
    if (skips.some((skip) => skip.ruleId === SPEC_RULE && skip.quote === finding.quote)) return [];
    seen.add(finding.quote);
    const found = values(finding.message);
    return [{ kind: "check", title: found ? `Kiểm lại số liệu ${found}` : "Kiểm lại số liệu", quote: finding.quote, finding }];
  });
  return [...blocking, ...checks];
}

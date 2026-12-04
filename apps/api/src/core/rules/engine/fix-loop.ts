import type { RuleConfig } from '../config/rule-config';
import { ruleSetVersion } from './rule-set';
import { runRules } from './runner';
import type { Finding, Rule, RuleReport } from './types';

export type FixLoopOptions<I> = {
  input: I;
  rules: Rule<I>[];
  judgeIds: string[];
  cfg: RuleConfig;
  textOf: (i: I) => string;
  fix: (i: I, findings: Finding[]) => Promise<I>;
  judgeFn: (ids: string[], text: string) => Promise<Finding[]>;
  maxFixes?: number;
};

const blocks = (f: Finding) => f.level === 'H' || f.level === 'B';

/** True when some rule blocks more often after the fix than before. */
function addsFindings(before: Finding[], after: Finding[]): boolean {
  const count = (list: Finding[], id: string) =>
    list.filter((f) => f.ruleId === id && blocks(f)).length;
  return after.some(
    (f) => blocks(f) && count(after, f.ruleId) > count(before, f.ruleId),
  );
}

/** Code checks first, judge only when they pass; up to maxFixes AI fix rounds; a fix that brings a new finding is discarded (WR-52). */
export async function runWithFixes<I>(
  o: FixLoopOptions<I>,
): Promise<{ output: I; report: RuleReport; rounds: number }> {
  const maxFixes = o.maxFixes ?? 2;
  const version = ruleSetVersion(o.rules as Rule<unknown>[], o.cfg);

  const evaluate = async (input: I) => {
    const code = await runRules(o.rules, input, o.cfg);
    const judged =
      code.passed && o.judgeIds.length
        ? await o.judgeFn(o.judgeIds, o.textOf(input))
        : null;
    const findings = [...code.findings, ...(judged ?? [])];
    const report: RuleReport = {
      ruleSetVersion: version,
      passed: !findings.some(blocks),
      findings,
    };
    return { report, code: code.findings, judged };
  };

  let output = o.input;
  let current = await evaluate(output);
  let rounds = 0;
  while (!current.report.passed && rounds < maxFixes) {
    rounds++;
    const candidate = await o.fix(
      output,
      current.report.findings.filter(blocks),
    );
    const next = await evaluate(candidate);
    // Judge results are comparable only when the judge ran both times.
    if (
      addsFindings(current.code, next.code) ||
      (current.judged &&
        next.judged &&
        addsFindings(current.judged, next.judged))
    )
      continue;
    output = candidate;
    current = next;
  }
  return { output, report: current.report, rounds };
}

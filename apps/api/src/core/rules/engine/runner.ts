import type { RuleConfig } from '../config/rule-config';
import { ruleSetVersion } from './rule-set';
import type { Finding, Rule, RuleReport } from './types';

const blocks = (f: Finding) => f.level === 'H' || f.level === 'B';

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    p,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`timeout ${ms}ms`)), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/** Fail-closed: a check that throws or hangs produces a blocking CHECK_ERROR finding. */
export async function runRules<I>(
  rules: Rule<I>[],
  input: I,
  cfg: RuleConfig,
  timeoutMs = 5000,
): Promise<RuleReport> {
  const findings: Finding[] = [];
  for (const rule of rules) {
    if (!rule.check) continue;
    const check = rule.check;
    try {
      findings.push(
        ...(await withTimeout(
          Promise.resolve().then(() => check(input, cfg)),
          timeoutMs,
        )),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      findings.push({
        ruleId: rule.id,
        level: rule.level === 'H' ? 'H' : 'B',
        message: `CHECK_ERROR: ${reason}`,
      });
    }
  }
  return {
    ruleSetVersion: ruleSetVersion(rules as Rule<unknown>[], cfg),
    passed: !findings.some(blocks),
    findings,
  };
}

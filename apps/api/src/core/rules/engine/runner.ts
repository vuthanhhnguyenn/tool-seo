import type { RuleConfig } from '../config/rule-config';
import {
  getRuleRuntimeOverride,
  getRuntimePhraseOverrides,
  recordRuntimeRuleExecution,
} from '../management/rule-runtime';
import { ruleSetVersion } from './rule-set';
import type { Finding, Rule, RuleReport } from './types';

const blocks = (f: Finding) => f.level === 'H' || f.level === 'B';

export function effectiveRuleSet<I>(rules: Rule<I>[], cfg: RuleConfig) {
  const effectiveCfg = { ...cfg, ...getRuntimePhraseOverrides() } as RuleConfig;
  const entries = rules.filter((rule) => rule.check).map((rule) => {
    const override = getRuleRuntimeOverride(rule.id);
    return { rule, level: override?.level ?? rule.level, enabled: override?.enabled ?? true, overridden: !!override };
  });
  const enabled = entries.filter((entry) => entry.enabled)
    .map(({ rule, level }) => ({ ...rule, level }));
  return {
    entries,
    effectiveCfg,
    version: ruleSetVersion(enabled as Rule<unknown>[], effectiveCfg),
  };
}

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
  options?: { recordExecution?: boolean },
): Promise<RuleReport> {
  const { entries, effectiveCfg, version } = effectiveRuleSet(rules, cfg);

  const findings: Finding[] = [];
  const checkedRuleIds: string[] = [];

  for (const { rule, enabled, level: effectiveLevel, overridden } of entries) {
    if (!enabled || !rule.check) continue;

    checkedRuleIds.push(rule.id);
    const check = rule.check;
    try {
      const emitted = await withTimeout(
        Promise.resolve().then(() => check(input, effectiveCfg)),
        timeoutMs,
      );
      findings.push(
        ...(overridden
          ? emitted.map((f) => ({ ...f, level: effectiveLevel }))
          : emitted),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      findings.push({
        ruleId: rule.id,
        level: effectiveLevel === 'H' ? 'H' : 'B',
        message: `CHECK_ERROR: ${reason}`,
      });
    }
  }

  const passed = !findings.some(blocks);
  if (checkedRuleIds.length > 0 && options?.recordExecution !== false) {
    recordRuntimeRuleExecution({
      ruleIds: checkedRuleIds,
      findings: findings.map((f) => ({
        ruleId: f.ruleId,
        level: f.level,
        message: f.message,
      })),
      passed,
    });
  }

  return {
    ruleSetVersion: version,
    passed,
    findings,
  };
}

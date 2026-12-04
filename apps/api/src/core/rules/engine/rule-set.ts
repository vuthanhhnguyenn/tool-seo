import { createHash } from 'node:crypto';
import type { RuleConfig } from '../config/rule-config';
import type { Rule } from './types';

export function ruleSetVersion(
  rules: Rule<unknown>[],
  cfg: RuleConfig,
): string {
  const ids = rules.map((r) => `${r.id}:${r.level}`).sort();
  return createHash('sha256')
    .update(JSON.stringify({ ids, cfg }))
    .digest('hex')
    .slice(0, 12);
}

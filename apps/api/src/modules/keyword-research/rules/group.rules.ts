// Rules for the AI grouping made before any lookup.
import { IntentSchema } from '@seo/shared';
import type { Finding, Rule } from '../../../core/rules/engine/types';
import { normalizeNumbers, words } from '../../../core/rules/text/normalize';
import { reasonProblem } from './filter.rules';

export type GroupInput = {
  inputIds: number[];
  groups: {
    headId: number;
    memberIds: number[];
    name: string;
    intent: string;
    reason: string;
  }[];
  unsure: number[];
};

const numbers = (s: string) =>
  [...new Set(normalizeNumbers(s))].sort().join(' ');

/** PG-04: both name numbers (sizes, layers) and they are not the same ones. */
export function differentSpec(a: string, b: string): boolean {
  const x = numbers(a);
  const y = numbers(b);
  return x !== '' && y !== '' && x !== y;
}

const rule = (
  id: string,
  check: (i: GroupInput) => string[],
): Rule<GroupInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((message) => ({ ruleId: id, level: 'B', message })),
});

export const groupRules: Rule<GroupInput>[] = [
  rule('PG-01', (i) => {
    const used = i.groups.flatMap((g) => g.memberIds);
    const seen = new Set(used);
    const out: string[] = [];
    const missing = i.inputIds.filter((id) => !seen.has(id));
    if (missing.length) out.push(`Thiếu id: ${missing.join(', ')}`);
    if (used.length !== seen.size) out.push('Có id nằm ở hai nhóm');
    if (used.some((id) => !i.inputIds.includes(id))) out.push('Có id lạ');
    return out;
  }),
  rule('PG-02', (i) =>
    i.groups
      .filter((g) => !g.memberIds.includes(g.headId))
      .map((g) => `Từ đại diện ${g.headId} không thuộc nhóm của nó`),
  ),
  rule('PG-03', (i) =>
    i.groups
      .filter(
        (g) =>
          !g.name.trim() ||
          words(g.name).length > 6 ||
          !IntentSchema.safeParse(g.intent).success,
      )
      .map((g) => `Nhóm "${g.name}": cần tên 1 đến 6 từ và intent hợp lệ`),
  ),
  rule('G-04', (i) =>
    i.groups.flatMap((g) => {
      const problem = reasonProblem(g.reason);
      return problem ? [`Nhóm "${g.name}": ${problem}`] : [];
    }),
  ),
];

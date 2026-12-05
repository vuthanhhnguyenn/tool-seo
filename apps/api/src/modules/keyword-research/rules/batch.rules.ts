// Runs the rules of one item over a batch answer; the finding's quote says which item failed.
import type { Finding, Rule } from '../../../core/rules/engine/types';

export type Batch<I> = { items: (I | null)[] };

export function batchRules<I>(
  missingId: string,
  rules: Rule<I>[],
): Rule<Batch<I>>[] {
  const missing: Rule<Batch<I>> = {
    id: missingId,
    level: 'B',
    enforce: ['C'],
    check: (batch): Finding[] =>
      batch.items.flatMap((item, i) =>
        item
          ? []
          : [
              {
                ruleId: missingId,
                level: 'B' as const,
                quote: String(i),
                message: 'Thiếu câu trả lời cho mục này',
              },
            ],
      ),
  };
  return [
    missing,
    ...rules.map((rule): Rule<Batch<I>> => ({
      id: rule.id,
      level: rule.level,
      enforce: rule.enforce,
      check: async (batch, cfg) => {
        const out: Finding[] = [];
        for (const [i, item] of batch.items.entries())
          if (item && rule.check)
            out.push(
              ...(await rule.check(item, cfg)).map((f) => ({
                ...f,
                quote: String(i),
              })),
            );
        return out;
      },
    })),
  ];
}

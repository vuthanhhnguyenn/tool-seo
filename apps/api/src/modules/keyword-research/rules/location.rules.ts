// Rules for the AI location grouping step (spec §"Phần 1: Tab địa điểm").
import type { Finding, Rule } from '../../../core/rules/engine/types';
import { normKey } from '../keyword';
import { reasonProblem } from './filter.rules';

export type LocationVerdict = {
  id: number;
  location: string | null;
  matchedText: string | null;
  reason: string;
};
export type LocationInput = {
  inputIds: number[];
  texts: Record<number, string>;
  verdicts: LocationVerdict[];
};

const hasLocation = (v: LocationVerdict) =>
  v.location !== null && v.location.trim() !== '';

const rule = (
  id: string,
  check: (i: LocationInput) => { quote: string; message: string }[],
): Rule<LocationInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((f) => ({ ruleId: id, level: 'B', ...f })),
});

const each = (
  id: string,
  check: (v: LocationVerdict, i: LocationInput) => string | null,
) =>
  rule(id, (i) =>
    i.verdicts.flatMap((v) => {
      const message = check(v, i);
      return message ? [{ quote: String(v.id), message }] : [];
    }),
  );

export const locationRules: Rule<LocationInput>[] = [
  each('LO-01', (v, i) => {
    if (!hasLocation(v))
      return v.matchedText === null
        ? null
        : 'Từ không có địa điểm nhưng vẫn ghi căn cứ';
    if (!v.matchedText?.trim())
      return 'Địa điểm thiếu đoạn căn cứ trong từ khóa';
    return normKey(i.texts[v.id] ?? '').includes(normKey(v.matchedText))
      ? null
      : 'Căn cứ địa điểm không có trong từ khóa';
  }),
  rule('LO-02', (i) => {
    const seen = new Set<number>();
    const findings = i.verdicts.flatMap((v) => {
      const problem = !i.inputIds.includes(v.id)
        ? 'Id lạ'
        : seen.has(v.id)
          ? 'Id lặp'
          : null;
      seen.add(v.id);
      return problem ? [{ quote: String(v.id), message: problem }] : [];
    });
    return [
      ...i.inputIds
        .filter((id) => !seen.has(id))
        .map((id) => ({ quote: String(id), message: 'Thiếu từ khóa này' })),
      ...findings,
    ];
  }),
  each('LO-03', (v) => (hasLocation(v) ? reasonProblem(v.reason) : null)),
];

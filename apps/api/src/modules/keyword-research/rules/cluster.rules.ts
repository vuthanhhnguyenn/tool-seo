// Rules for the AI decisions of step 4 (spec rules §8 bước 4).
import { IntentSchema } from '@seo/shared';
import { normalizeUrl } from '../../../core/search/url';
import type { Finding, Rule } from '../../../core/rules/engine/types';
import { words } from '../../../core/rules/text/normalize';
import { normKey } from '../keyword';
import { reasonProblem } from './filter.rules';

export type PairInput = {
  shared: number;
  headUrlCount: number;
  otherUrlCount: number;
  merge: boolean;
  reason: string;
};
export type NameInput = {
  name: string;
  intent: string;
  reason: string;
  evidence: string[];
  headTop: string[];
  headId: number;
  members: { id: number; volume: number | null }[];
};

const PAGE_TYPES = [
  'bai',
  'blog',
  'danh muc',
  'san pham',
  'trang',
  'video',
  'dien dan',
  'san thuong mai',
];

const rule = <I>(id: string, check: (i: I) => string | null): Rule<I> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] => {
    const message = check(i);
    return message ? [{ ruleId: id, level: 'B', message }] : [];
  },
});

export const pairRules: Rule<PairInput>[] = [
  rule('CL-01', (i) =>
    i.shared >= 4 && i.shared <= 6
      ? null
      : 'AI chỉ được quyết cặp trùng 4 đến 6 trang',
  ),
  rule('CL-02', (i) => {
    const key = normKey(i.reason);
    return new RegExp(`(?<!\\d)${i.shared}(?!\\d)`).test(key) &&
      PAGE_TYPES.some((t) => key.includes(t))
      ? null
      : `Lý do phải nêu số trang trùng (${i.shared}) và dạng trang đang đứng top`;
  }),
  rule('CL-06', (i) =>
    i.headUrlCount && i.otherUrlCount
      ? null
      : 'Thiếu kết quả tìm kiếm của một trong hai từ',
  ),
  rule('G-04', (i) => reasonProblem(i.reason)),
];

export const nameRules: Rule<NameInput>[] = [
  rule('CL-03', (i) => {
    const max = Math.max(...i.members.map((m) => m.volume ?? -1));
    const head = i.members.find((m) => m.id === i.headId)?.volume ?? -1;
    return head >= max
      ? null
      : 'Từ đại diện không phải từ có lượt tìm cao nhất';
  }),
  rule('CL-04', (i) => {
    if (!i.name.trim() || words(i.name).length > 6)
      return 'Tên cụm phải có từ 1 đến 6 từ';
    return IntentSchema.safeParse(i.intent).success
      ? null
      : 'Intent phải là một trong 4 giá trị cho phép';
  }),
  rule('CL-05', (i) => {
    const top = new Set(i.headTop.slice(0, 10).map(normalizeUrl));
    const proof = new Set(
      i.evidence.map(normalizeUrl).filter((u) => top.has(u)),
    );
    return proof.size >= Math.min(3, top.size) && proof.size > 0
      ? null
      : 'Cần ít nhất 3 URL top 10 làm bằng chứng';
  }),
  rule('G-04', (i) => reasonProblem(i.reason)),
];

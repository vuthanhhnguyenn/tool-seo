// WR-19: the editing pass may only fix, never add ideas or change headings.
import { type ArticleDraft, fullText } from '../article/article.type';
import type { Rule } from '../engine/types';
import { nfc, normalizeNumbers, words } from '../text/normalize';

export type EditCheckInput = {
  before: ArticleDraft;
  after: ArticleDraft;
  changes: string[];
};

const heads = (a: ArticleDraft) =>
  a.sections.map((s) => `${s.level}|${nfc(s.heading).trim()}`).join('\n');
const MAX_GROWTH = 1.1;

export const editRules: Rule<EditCheckInput>[] = [
  {
    id: 'WR-19',
    level: 'B',
    enforce: ['C'],
    check: ({ before, after, changes }) => {
      const was = fullText(before);
      const now = fullText(after);
      const had = new Set(normalizeNumbers(was));
      const out = normalizeNumbers(now)
        .filter((n) => !had.has(n))
        .map((n) => `Biên tập thêm số liệu "${n}"`);
      if (heads(before) !== heads(after)) out.push('Biên tập đã đổi heading');
      if (words(now).length > words(was).length * MAX_GROWTH)
        out.push('Bài dài thêm quá 10% sau biên tập, có dấu hiệu thêm ý mới');
      if (was !== now && changes.length === 0)
        out.push('Thiếu danh sách những gì đã sửa');
      return out.map((message) => ({
        ruleId: 'WR-19',
        level: 'B' as const,
        message,
      }));
    },
  },
];

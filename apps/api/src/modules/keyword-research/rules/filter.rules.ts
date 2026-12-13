// Rules for the AI keyword filter (spec rules §8 bước 3 and §7).
import { DropReasonSchema } from '@seo/shared';
import type { Finding, Rule } from '../../../core/rules/engine/types';
import { sentences } from '../../../core/rules/text/normalize';
import { normKey } from '../keyword';

export type Verdict = {
  id: number;
  keep: boolean;
  dropReason: string | null;
  groupId: number | null;
  confidence: number;
  relevance: number;
  unsure?: boolean;
  spelling?: string;
  reason: string;
};
export type FilterInput = {
  inputIds: number[];
  verdicts: Verdict[];
  groupIds: number[];
  /** The run is looking for products the company does not sell yet. */
  newProduct: boolean;
};

const EMPTY_REASONS = ['vi phu hop', 'vi lien quan', 'phu hop', 'lien quan'];

/** G-04: at most 2 sentences and more than an empty phrase. */
export function reasonProblem(reason: string): string | null {
  const key = normKey(reason).replace(/[.!]+$/, '');
  if (!key || EMPTY_REASONS.includes(key))
    return 'Lý do chung chung hoặc trống';
  return sentences(reason).length > 2 ? 'Lý do dài quá 2 câu' : null;
}

const rule = (
  id: string,
  check: (i: FilterInput) => { quote: string; message: string }[],
): Rule<FilterInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((f) => ({ ruleId: id, level: 'B', ...f })),
});

const each = (
  id: string,
  check: (v: Verdict, i: FilterInput) => string | null,
) =>
  rule(id, (i) =>
    i.verdicts.flatMap((v) => {
      const message = check(v, i);
      return message ? [{ quote: String(v.id), message }] : [];
    }),
  );

export const filterRules: Rule<FilterInput>[] = [
  each('FI-01', (v) => {
    if (v.keep) return v.dropReason ? 'Từ được giữ lại có lý do loại' : null;
    return DropReasonSchema.safeParse(v.dropReason).success
      ? null
      : 'Từ bị loại thiếu lý do trong danh mục';
  }),
  each('FI-02', (v, i) =>
    v.keep && (v.groupId === null || !i.groupIds.includes(v.groupId))
      ? 'Từ được giữ chưa gắn nhóm sản phẩm có trong catalog'
      : null,
  ),
  each('FI-03', (v) =>
    v.dropReason === 'luot_tim_thap'
      ? 'Từ lượt tìm thấp vẫn là từ tiềm năng, không được loại vì lý do này'
      : null,
  ),
  each('FI-04', (v, i) =>
    i.newProduct && v.dropReason === 'khong_ban_san_pham_nay'
      ? 'Lượt này tìm sản phẩm mới, không được loại vì công ty chưa bán sản phẩm đó'
      : null,
  ),
  rule('FI-05', (i) => {
    const seen = new Set(i.verdicts.map((v) => v.id));
    return i.inputIds
      .filter((id) => !seen.has(id))
      .map((id) => ({ quote: String(id), message: 'Thiếu từ khóa này' }));
  }),
  each('G-04', (v) => reasonProblem(v.reason)),
  each('G-05', (v) =>
    v.confidence >= 0 && v.confidence <= 1
      ? null
      : 'Độ chắc chắn phải từ 0 đến 1',
  ),
  each('G-06', (v) =>
    Number.isInteger(v.relevance) && v.relevance >= 1 && v.relevance <= 5
      ? null
      : 'Mức liên quan phải là số nguyên từ 1 đến 5',
  ),
  rule('G-14', (i) => {
    const seen = new Set<number>();
    return i.verdicts.flatMap((v) => {
      const problem = !i.inputIds.includes(v.id)
        ? 'Id lạ'
        : seen.has(v.id)
          ? 'Id lặp'
          : null;
      seen.add(v.id);
      return problem ? [{ quote: String(v.id), message: problem }] : [];
    });
  }),
];

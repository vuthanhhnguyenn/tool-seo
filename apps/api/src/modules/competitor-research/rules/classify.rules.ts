// Rules for AI disambiguation of ambiguous competitor pages (spec rules §7 & §8 bước 8).
import { IntentSchema, PageKindSchema } from '@seo/shared';
import type { Finding, Rule } from '../../../core/rules/engine/types';
import { deaccent } from '../../../core/rules/text/deaccent';
import { sentences } from '../../../core/rules/text/normalize';

export type ClassifyItem = {
  pageId: number;
  kind: string;
  intent: string | null;
  confidence: number;
  reason: string;
};

export type ClassifyInput = {
  inputPageIds: number[];
  items: ClassifyItem[];
};

const EMPTY_REASONS = new Set([
  'vi phu hop',
  'vi lien quan',
  'phu hop',
  'lien quan',
  'trang san pham',
  'bai blog',
]);

export function reasonProblem(reason: string): string | null {
  const key = deaccent(reason)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!key || key.length < 8 || EMPTY_REASONS.has(key))
    return 'Lý do quá ngắn, trống hoặc chung chung';
  if (sentences(reason).length > 2) return 'Lý do dài quá 2 câu';
  return null;
}

const rule = (
  id: string,
  check: (i: ClassifyInput) => { quote: string; message: string }[],
): Rule<ClassifyInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i): Finding[] =>
    check(i).map((f) => ({ ruleId: id, level: 'B', ...f })),
});

export const classifyRules: Rule<ClassifyInput>[] = [
  rule('TY-02', (i) =>
    i.items.flatMap((item) => {
      if (!PageKindSchema.safeParse(item.kind).success) {
        return [
          { quote: String(item.pageId), message: 'Loại trang không hợp lệ' },
        ];
      }
      if (
        item.intent !== null &&
        !IntentSchema.safeParse(item.intent).success
      ) {
        return [{ quote: String(item.pageId), message: 'Intent không hợp lệ' }];
      }
      if (item.kind === 'irrelevant' && item.intent !== null) {
        return [
          {
            quote: String(item.pageId),
            message: 'Trang không liên quan phải có intent = null',
          },
        ];
      }
      return [];
    }),
  ),
  rule('G-04', (i) =>
    i.items.flatMap((item) => {
      const msg = reasonProblem(item.reason);
      return msg ? [{ quote: String(item.pageId), message: msg }] : [];
    }),
  ),
  rule('G-05', (i) =>
    i.items.flatMap((item) =>
      item.confidence >= 0 && item.confidence <= 1
        ? []
        : [
            {
              quote: String(item.pageId),
              message: 'Độ chắc chắn phải nằm trong khoảng 0 đến 1',
            },
          ],
    ),
  ),
  rule('G-14', (i) => {
    const allowed = new Set(i.inputPageIds);
    const seen = new Set<number>();
    return i.items.flatMap((item) => {
      const msg = !allowed.has(item.pageId)
        ? 'pageId lạ không thuộc đầu vào'
        : seen.has(item.pageId)
          ? 'pageId bị lặp'
          : null;
      seen.add(item.pageId);
      return msg ? [{ quote: String(item.pageId), message: msg }] : [];
    });
  }),
];

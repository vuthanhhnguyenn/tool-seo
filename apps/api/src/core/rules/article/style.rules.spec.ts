import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleDraft } from './article.type';
import { styleRules } from './style.rules';

const cfg = loadRuleConfig();

const draft = (text: string): ArticleDraft => ({
  title: 'Thùng carton chuyển nhà',
  meta: '',
  slug: 'thung-carton',
  focusKeyword: 'thùng carton',
  secondary: {},
  intro: '',
  sections: [{ heading: 'Chọn thùng', level: 2, text, sourceIds: ['SP-1'] }],
});

const g10 = async (text: string) =>
  (
    await runRules(
      styleRules.filter((r) => r.id === 'G-10'),
      draft(text),
      cfg,
    )
  ).findings;

describe('G-10: nothing internal reaches the reader', () => {
  it.each([
    'Nguồn mô tả loại thùng này dùng cho đồ gốm sứ.',
    'Nguồn hiện chưa nêu mức chịu tải của từng loại.',
    'Dữ liệu nguồn không ghi độ dày.',
  ])('flags talk about the writer sources: %s', async (text) => {
    expect(await g10(text)).toHaveLength(1);
  });

  it('allows ordinary uses of the word', async () => {
    expect(
      await g10('Thùng có nguồn gốc rõ ràng, đặt theo nguồn hàng của shop.'),
    ).toHaveLength(0);
  });
});

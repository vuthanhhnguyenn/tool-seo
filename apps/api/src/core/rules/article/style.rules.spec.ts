import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleCheckInput } from './structure.rules';
import { styleRules } from './style.rules';

const cfg = loadRuleConfig();

const input = (text: string): ArticleCheckInput => ({
  draft: {
    title: 'Thùng carton chuyển nhà',
    meta: '',
    slug: 'thung-carton',
    focusKeyword: 'thùng carton',
    secondary: {},
    intro: '',
    sections: [{ heading: 'Chọn thùng', level: 2, text }],
  },
  facts: '',
  catalogText: '',
  terms: [[]],
  longTail: [],
  competitorTexts: [],
});
const findings = async (id: string, text: string) =>
  (
    await runRules(
      styleRules.filter((r) => r.id === id),
      input(text),
      cfg,
    )
  ).findings;

const cases: [string, string, boolean][] = [
  ['WR-07', '- a\n- b\n- c', false],
  ['WR-07', '- a\n- b', true],
  ['WR-12', 'Bạn đang tìm thùng carton?', true],
  ['WR-12', 'Thùng carton có nhiều cỡ.', false],
  ['WR-28', 'Bền hơn hàng trôi nổi.', true],
  ['WR-28', 'Bền hơn thùng 3 lớp.', false],
  ['WR-44', 'Đó chính là điểm khác.', true],
  ['WR-44', 'Thùng 5 lớp chịu tải 20 kg.', false],
  ['G-11', 'Mang nay dung de quan thung hang.', true],
  ['G-11', 'Màng nay dùng để quấn thùng hàng.', false],
  ['G-19', 'Thùng dùng cho packaging.', true],
  ['G-19', 'Thùng carton (packaging) chịu tải tốt.', false],
  ['G-20', 'Giá nhập của thùng này thấp.', true],
  ['G-20', 'Thùng có nguồn gốc rõ ràng, đặt theo nguồn hàng của shop.', false],
];

describe('style rules', () => {
  it.each(cases)('%s case %# → findings=%s', async (id, text, expected) =>
    expect([id, (await findings(id, text)).length > 0]).toEqual([id, expected]),
  );
  it('every style rule has one clean and one flagged case', () => {
    const ids = styleRules.map((r) => r.id);
    for (const r of styleRules)
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
    expect(ids).toContain('G-20');
    expect(ids).not.toContain('G-10');
  });
});

describe('G-20: nothing internal reaches the reader', () => {
  it.each([
    'Nguồn mô tả loại thùng này dùng cho đồ gốm sứ.',
    'Nguồn hiện chưa nêu mức chịu tải của từng loại.',
    'Dữ liệu nguồn không ghi độ dày.',
    'Giá nhập của thùng này thấp.',
    'Giá vốn của thùng này thấp.',
    'Hupuna giữ giá vốn ở mức thấp.',
    'Giá vốn mỗi hộp khoảng 3.000 đồng.',
  ])('flags internal terms: %s', async (text) => {
    const r = await runRules(
      styleRules.filter((x) => x.id === 'G-20'),
      input(text),
      cfg,
    );
    expect(r.findings).toHaveLength(1);
    expect(r.findings[0]?.level).toBe('H');
    expect(r.passed).toBe(false);
  });

  it('allows the cost of the business of the reader', async () => {
    expect(
      await findings(
        'G-20',
        'Bao bì chiếm từ 3 đến 8 phần trăm tổng giá vốn sản phẩm.',
      ),
    ).toHaveLength(0);
  });

  it('allows ordinary uses of the word', async () => {
    expect(
      await findings(
        'G-20',
        'Thùng có nguồn gốc rõ ràng, đặt theo nguồn hàng của shop.',
      ),
    ).toHaveLength(0);
  });
});

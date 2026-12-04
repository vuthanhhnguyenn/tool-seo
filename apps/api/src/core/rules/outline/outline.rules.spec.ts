import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { Outline, OutlineSection } from './outline.type';
import { outlineRules } from './outline.rules';

const cfg = loadRuleConfig();
const sec = (
  heading: string,
  extra: Partial<OutlineSection> = {},
): OutlineSection => ({
  heading,
  level: 2,
  goal: 'Biết thông số',
  secondary: [],
  sourceIds: ['c1'],
  targetWords: 150,
  ...extra,
});
const good: Outline = {
  titles: [
    'Màng PE là gì? Công dụng, phân loại và cách chọn mua',
    'Màng PE là gì và nên chọn loại nào cho kho hàng nhỏ',
    'Màng PE quấn hàng: thông số, loại phổ biến, cách chọn',
  ],
  meta: 'Màng PE là màng nhựa mỏng dùng quấn và bọc hàng. Bài này nêu thông số thật, các loại phổ biến và cách chọn đúng khổ, đúng độ dày cho kho.',
  slug: 'mang-pe-la-gi',
  focusKeyword: 'màng PE',
  sections: [
    sec('Màng PE là gì'),
    sec('Các loại màng PE'),
    sec('Thông số cần xem'),
    sec('Cách chọn theo nhu cầu'),
  ],
  faq: ['Màng PE có tái chế được không?'],
};
const run = async (id: string, o: Outline) =>
  (
    await runRules(
      outlineRules.filter((r) => r.id === id),
      o,
      cfg,
    )
  ).passed;
const withSections = (sections: OutlineSection[]): Outline => ({
  ...good,
  sections,
});

const cases: [string, Outline, boolean][] = [
  ['OL-01', good, true],
  [
    'OL-01',
    {
      ...good,
      titles: [
        'Hướng dẫn chọn màng PE cho kho hàng nhỏ và vừa',
        good.titles[1],
        good.titles[2],
      ],
    },
    false,
  ],
  ['OL-03', good, true],
  [
    'OL-03',
    {
      ...good,
      meta: 'Màng PE giá tốt, click ngay để xem thêm thông tin chi tiết về sản phẩm của Hupuna hôm nay nhé bạn ơi, đừng bỏ lỡ cơ hội này.',
    },
    false,
  ],
  ['OL-04', good, true],
  ['OL-04', withSections([sec('A'), sec('B'), sec('C')]), false],
  ['OL-12', good, true],
  [
    'OL-12',
    withSections([sec('Tìm hiểu về màng PE'), ...good.sections.slice(1)]),
    false,
  ],
  ['OL-13', good, true],
  [
    'OL-13',
    withSections([sec('Màng PE 🔥'), ...good.sections.slice(1)]),
    false,
  ],
  ['OL-14', good, true],
  [
    'OL-14',
    withSections([
      sec('Màng PE là gì', { goal: '' }),
      ...good.sections.slice(1),
    ]),
    false,
  ],
  ['OL-15', good, true],
  [
    'OL-15',
    withSections([
      sec('A', { secondary: ['khổ màng'] }),
      sec('B', { secondary: ['khổ màng'] }),
      sec('C'),
      sec('D'),
    ]),
    false,
  ],
  ['OL-17', good, true],
  [
    'OL-17',
    withSections([sec('Màng PE Là Gì'), ...good.sections.slice(1)]),
    false,
  ],
  ['OL-19', good, true],
  ['OL-19', { ...good, slug: 'Màng-PE' }, false],
  [
    'OL-21',
    withSections([
      sec('A', { sourceIds: [], goal: '[CẦN BỔ SUNG: thông số]' }),
      ...good.sections.slice(1),
    ]),
    true,
  ],
  [
    'OL-21',
    withSections([sec('A', { sourceIds: [] }), ...good.sections.slice(1)]),
    false,
  ],
];

describe('outline rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, o, ok) =>
    expect([id, await run(id, o)]).toEqual([id, ok]),
  );
  it('every outline rule has one passing and one failing case', () => {
    for (const r of outlineRules)
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
  });
  it('OL-04 rejects a lone H3 under an H2', async () =>
    expect(
      await run(
        'OL-04',
        withSections([...good.sections, sec('Con', { level: 3 })]),
      ),
    ).toBe(false));
});

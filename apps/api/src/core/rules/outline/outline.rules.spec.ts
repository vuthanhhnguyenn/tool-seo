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
  angle: 'Mục này cho biết thông số cần thiết.',
  mustCover: ['độ dày', 'khổ rộng'],
  secondary: [],
  terms: [],
  needsData: [],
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
  reader: 'Nhân viên kho đang so sánh các loại màng.',
  articleGoal: 'Đọc xong chọn được đúng loại màng.',
  entities: [],
};
const run = async (id: string, o: Outline) =>
  (
    await runRules(
      outlineRules.filter((r) => r.id === id),
      o,
      cfg,
    )
  ).findings;
const withSections = (sections: OutlineSection[]): Outline => ({
  ...good,
  sections,
});

describe('OL-13 keyword repetition', () => {
  const headings = Array.from({ length: 5 }, (_, i) => sec(`Mục ${i + 1} về màng PE`));

  it('allows four out of five H2s with the keyword, even with a matching H3', async () => {
    const sections = [
      ...headings.slice(0, 4), sec('Cách chọn cuộn quấn tay'), sec('Màng PE đen', { level: 3 }),
    ];
    expect(await run('OL-13', withSections(sections))).toEqual([]);
  });

  it('warns when all five H2s contain the keyword, even with an unrelated H3', async () => {
    const sections = [...headings, sec('Cuộn quấn tay', { level: 3 })];
    expect(await run('OL-13', withSections(sections))).toEqual([
      expect.objectContaining({
        message: 'Cả 5 H2 đều có từ khóa chính, nên để ít nhất một H2 gọi tên khác',
      }),
    ]);
  });

  it('allows two H2s containing the keyword', async () => {
    expect(await run('OL-13', withSections(headings.slice(0, 2)))).toEqual([]);
  });
});

const cases: [string, Outline, boolean][] = [
  ['OL-28', { ...good, sections: [sec('Kích thước hộp', { needsData: ['kích thước'] })] }, true],
  ['OL-28', good, false],
  ['OL-29', withSections([sec('Carton 3 lớp và 5 lớp khác nhau thế nào?', { mustCover: ['Chọn theo hàng'], terms: [] })]), true],
  ['OL-29', withSections([sec('Carton 3 lớp và 5 lớp khác nhau thế nào?', { mustCover: ['Sóng B, sóng C'] })]), false],
  ['OL-01', good, false],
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
    true,
  ],
  ['OL-03', good, false],
  [
    'OL-03',
    {
      ...good,
      meta: 'Màng PE giá tốt, click ngay để xem thêm thông tin chi tiết về sản phẩm của Hupuna hôm nay nhé bạn ơi, đừng bỏ lỡ cơ hội này.',
    },
    true,
  ],
  ['OL-04', good, false],
  ['OL-04', withSections([sec('A', { level: 3 }), sec('B')]), true],
  ['OL-12', good, false],
  [
    'OL-12',
    withSections([sec('Tìm hiểu về màng PE'), ...good.sections.slice(1)]),
    true,
  ],
  ['OL-13', good, false],
  ['OL-13', withSections([sec('Màng PE 🔥'), ...good.sections.slice(1)]), true],
  ['OL-14', good, false],
  [
    'OL-14',
    withSections([
      sec('Màng PE là gì', { angle: '' }),
      ...good.sections.slice(1),
    ]),
    true,
  ],
  ['OL-15', good, false],
  [
    'OL-15',
    withSections([
      sec('A', { secondary: ['khổ màng'] }),
      sec('B', { secondary: ['khổ màng'] }),
      sec('C'),
      sec('D'),
    ]),
    true,
  ],
  ['OL-17', good, false],
  [
    'OL-17',
    withSections([sec('Màng PE Là Gì'), ...good.sections.slice(1)]),
    true,
  ],
  ['OL-19', good, false],
  ['OL-19', { ...good, slug: 'Màng-PE' }, true],
  ['OL-23', good, false],
  ['OL-23', { ...good, entities: ['sóng B', 'định lượng giấy'] }, true],
];

it('OL-29 reads planned terms and ignores a heading about one type of carton', async () => {
  expect(await run('OL-29', withSections([
    sec('Carton 3 lớp hay 5 lớp', { mustCover: ['Chọn theo hàng'], terms: ['tải trọng'] }),
    sec('Carton 3 lớp dùng để làm gì?', { mustCover: ['Chọn theo hàng'] }),
    sec('Các lỗi hay gặp khi đóng hàng', { mustCover: ['Chọn theo hàng'] }),
    sec('Hãy chọn mẫu phù hợp với hàng', { mustCover: ['Chọn theo hàng'] }),
  ]))).toEqual([]);
});

it('OL-29 needs a choice question, not just "và" with "nào"', async () => {
  expect(await run('OL-29', withSections([
    sec('Bảo quản và vận chuyển hộp carton thế nào?', { mustCover: ['Chọn theo hàng'] }),
  ]))).toEqual([]);
  expect((await run('OL-29', withSections([
    sec('Carton 3 lớp và 5 lớp loại nào bền hơn?', { mustCover: ['Chọn theo hàng'], terms: [] }),
  ]))).length).toBe(1);
});

describe('outline rules', () => {
  it.each(cases)('%s case %# → findings=%s', async (id, o, expected) =>
    expect([id, (await run(id, o)).length > 0]).toEqual([id, expected]),
  );
  it('every outline rule has one clean and one flagged case', () => {
    for (const r of outlineRules)
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
    expect(outlineRules.map((r) => r.id)).not.toContain('OL-21');
  });

  it('OL-01 combines title suggestions without blocking the outline', async () => {
    const r = await runRules(
      outlineRules.filter((x) => x.id === 'OL-01'),
      {
        ...good,
        titles: ['Chọn màng PE', good.titles[1], good.titles[2]],
      },
      cfg,
    );
    expect(r.passed).toBe(true);
    expect(r.findings.map((f) => f.level)).toEqual(['W']);
  });

  it('OL-03 combines short and missing-keyword advice', async () => {
    const r = await runRules(
      outlineRules.filter((x) => x.id === 'OL-03'),
      { ...good, meta: 'Meta ngắn.' },
      cfg,
    );
    expect(r.passed).toBe(true);
    expect(r.findings.map((f) => f.level)).toEqual(['W']);
  });

  it('OL-14 wants an angle, two must-cover ideas and a length', async () => {
    for (const bad of [
      sec('A', { angle: ' ' }),
      sec('A', { mustCover: ['chỉ một ý'] }),
      sec('A', { targetWords: 0 }),
    ]) {
      const r = await run(
        'OL-14',
        withSections([bad, ...good.sections.slice(1)]),
      );
      expect(r.map((f) => f.ruleId)).toEqual(['OL-14']);
    }
  });

  it('OL-04 accepts a short outline with a lone H3 under an H2', async () =>
    expect(
      (
        await run(
          'OL-04',
          withSections([sec('A'), sec('Con', { level: 3 })]),
        )
      ).length,
    ).toBe(0));

  it('OL-23 is quiet when a mustCover line carries the entity', async () => {
    const covered: Outline = {
      ...good,
      entities: ['sóng B'],
      sections: good.sections.map((s, i) =>
        i === 0
          ? { ...s, mustCover: [...(s.mustCover ?? []), 'nêu rõ sóng B'] }
          : s,
      ),
    };
    expect(await run('OL-23', covered)).toEqual([]);
  });
});

test.each([
  ['Kích thước hộp phổ biến', ['bảng kích thước hộp'], 1],
  ['Kích thước hộp phổ biến', [], 0],
  ['Cách chọn hộp', ['giá'], 0],
] as const)('OL-28 kiểm tra lời hứa trong %s', async (heading, needsData, count) => {
  expect(await run('OL-28', { ...good, sections: [sec(heading, { needsData: [...needsData] })] })).toHaveLength(count);
});

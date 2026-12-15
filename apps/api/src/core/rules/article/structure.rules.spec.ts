import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { Outline } from '../outline/outline.type';
import { type ArticleCheckInput, structureRules } from './structure.rules';

const cfg = loadRuleConfig();
const body = (n: number) => Array.from({ length: n }, () => 'chữ').join(' ');

function input(
  over: {
    text?: string;
    extra?: boolean;
    target?: number;
    facts?: string;
    catalogText?: string;
    terms?: string[][];
    longTail?: string[];
    competitor?: string;
  } = {},
): ArticleCheckInput {
  const outline: Outline = {
    titles: ['a', 'b', 'c'],
    meta: '',
    slug: 'a',
    focusKeyword: 'màng PE',
    faq: [],
    reader: '',
    articleGoal: '',
    entities: [],
    sections: [
      {
        heading: 'Thông số',
        level: 2,
        angle: 'Mục này cho biết thông số.',
        mustCover: ['độ dày', 'khổ rộng'],
        secondary: [],
        terms: [],
        needsData: [],
        targetWords: over.target ?? 6,
      },
    ],
  };
  return {
    draft: {
      title: 'a',
      meta: '',
      slug: 'a',
      focusKeyword: 'màng PE',
      secondary: {},
      intro: '',
      sections: [
        { heading: 'Thông số', level: 2, text: over.text ?? 'Màng dày.' },
        ...(over.extra
          ? [{ heading: 'Thêm', level: 2 as const, text: 'x' }]
          : []),
      ],
    },
    outline,
    facts: over.facts ?? '',
    catalogText: over.catalogText ?? '',
    terms: over.terms ?? [[]],
    longTail: over.longTail ?? [],
    competitorTexts: [over.competitor ?? 'Đối thủ viết về chuyện khác hẳn.'],
  };
}
const findings = async (id: string, i: ArticleCheckInput) =>
  (
    await runRules(
      structureRules.filter((r) => r.id === id),
      i,
      cfg,
    )
  ).findings;

const introOf = (intro: string): ArticleCheckInput => {
  const base = input();
  return { ...base, draft: { ...base.draft, intro } };
};
const cases: [string, ArticleCheckInput, boolean][] = [
  ['WR-72', introOf(body(60)), false],
  ['WR-72', introOf(body(20)), true],
  ['WR-01', input(), false],
  ['WR-01', input({ extra: true }), true],
  ['WR-03', input({ text: body(6) }), false],
  ['WR-03', input({ text: body(20) }), true],
  [
    'WR-18',
    input({
      text: 'Màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa nhé.',
      competitor:
        'Họ nói màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa.',
    }),
    false,
  ],
  [
    'WR-18',
    input({
      text: 'Màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa qua nhiều điểm giao nhận.',
      competitor:
        'Họ nói màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa qua nhiều điểm giao nhận.',
    }),
    true,
  ],
  ['WR-24', input(), false],
  ['WR-24', input({ text: 'Giá: [CẦN BỔ SUNG: giá].' }), true],
  ['WR-32', input(), false],
  ['WR-32', input({ text: 'Thông số. Màng dày 0,5 mm.' }), true],
  ['WR-66', input({ text: body(40) }), false],
  ['WR-66', input({ text: 'Màng dày.' }), true],
  ['WR-67', input({ text: 'Màng PE giúp hàng ổn định khi chở.' }), false],
  [
    'WR-67',
    input({
      text: body(30) + '\n\nĐiều này giúp hàng ổn định.',
    }),
    true,
  ],
  ['WR-68', input({ text: `${body(60)} dày 20 micron.` }), false],
  ['WR-68', input({ text: body(60) }), true],
  ['WR-63', input(), false],
  [
    'WR-63',
    {
      ...input(),
      draft: {
        ...input().draft,
        sections: [
          {
            heading: 'Thông số',
            level: 2 as const,
            text: 'Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp rất nhiều.',
          },
          {
            heading: 'Thêm',
            level: 2 as const,
            text: 'Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp rõ rệt.',
          },
        ],
      },
    },
    true,
  ],
  ['WR-64', input(), false],
  [
    'WR-64',
    {
      ...input({ text: 'Chỉ có sóng B được nhắc ở đây.' }),
      terms: [['sóng B', 'định lượng giấy', 'khổ 50 cm']],
    },
    true,
  ],
  ['WR-50', input(), false],
  [
    'WR-50',
    {
      ...input({ text: 'Màng PE dai, màng PE trong, màng PE rẻ.', terms: [['màng PE']] }),
      draft: { ...input({ text: 'Màng PE dai, màng PE trong, màng PE rẻ.' }).draft,
        focusKeyword: 'màng PE quấn tay' },
    },
    true,
  ],
];

describe('structure rules', () => {
  it.each(cases)('%s case %# → findings=%s', async (id, i, expected) =>
    expect([id, (await findings(id, i)).length > 0]).toEqual([id, expected]),
  );
  it('every structure rule has one clean and one flagged case', () => {
    for (const r of structureRules)
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
  });

  it('WR-01 stays quiet when no outline was given', async () => {
    const i = input();
    delete i.outline;
    expect(await findings('WR-01', i)).toEqual([]);
  });

  it('WR-03 now allows ±40% around the plan', async () => {
    expect(await findings('WR-03', input({ text: body(8) }))).toEqual([]);
    expect((await findings('WR-03', input({ text: body(9) }))).length).toBe(1);
    expect((await findings('WR-03', input({ text: body(3) }))).length).toBe(1);
  });

  it('WR-63 flags a near-duplicate sentence across two sections, not inside one', async () => {
    const near = (tail: string) => ({
      ...input(),
      draft: {
        ...input().draft,
        sections: [
          {
            heading: 'Thông số',
            level: 2 as const,
            text: `Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp ${tail}`,
          },
          {
            heading: 'Cách chọn',
            level: 2 as const,
            text: `Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp ${tail}`,
          },
        ],
      },
    });
    expect(
      (await findings('WR-63', near('rất nhiều.'))).map((f) => f.ruleId),
    ).toEqual(['WR-63']);
    const sameSection = {
      ...input(),
      draft: {
        ...input().draft,
        sections: [
          {
            heading: 'Thông số',
            level: 2 as const,
            text: 'Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp rất nhiều. Thùng carton 5 lớp chịu tải tốt hơn thùng 3 lớp rõ rệt.',
          },
        ],
      },
    };
    expect(await findings('WR-63', sameSection)).toEqual([]);
  });

  it('WR-64 only reports sections below half coverage', async () => {
    const r = await findings('WR-64', {
      ...input({ text: 'Chỉ có sóng B được nhắc ở đây.' }),
      terms: [['sóng B', 'định lượng giấy', 'khổ 50 cm']],
    });
    expect(r.map((f) => f.message)).toEqual([
      'Mục "Thông số" thiếu hơn một nửa cụm liên quan: "định lượng giấy", "khổ 50 cm"',
    ]);
    const covered = await findings('WR-64', {
      ...input({ text: 'Có sóng B, định lượng giấy và khổ 50 cm.' }),
      terms: [['sóng B', 'định lượng giấy', 'khổ 50 cm']],
    });
    expect(covered).toEqual([]);
  });

  it('WR-50 flags a term repeated 5 times across the article', async () => {
    const text = Array.from(
      { length: 5 },
      (_, i) => `Đoạn ${i} nói về sóng B.`,
    ).join('\n\n');
    const r = await findings('WR-50', {
      ...input({ text }),
      terms: [['sóng B']],
    });
    expect(r.map((f) => f.message)).toContain('"sóng B" lặp quá 4 lần cả bài');
  });
});

describe('intro answer capsule (WR-72)', () => {
  const withIntro = (intro: string): ArticleCheckInput => {
    const base = input();
    return { ...base, draft: { ...base.draft, intro } };
  };
  it('flags an opening paragraph outside 25-90 words and passes one inside', async () => {
    expect(await findings('WR-72', withIntro(body(20)))).toHaveLength(1);
    expect(await findings('WR-72', withIntro(body(95)))).toHaveLength(1);
    expect(await findings('WR-72', withIntro(body(90)))).toHaveLength(0);
  });
  it('judges only the first paragraph and skips an empty intro', async () => {
    expect(
      await findings('WR-72', withIntro(`${body(60)}\n\n${body(10)}`)),
    ).toHaveLength(0);
    expect(await findings('WR-72', withIntro(''))).toHaveLength(0);
  });
});

describe('answer, opener and vague-paragraph edges (WR-66, WR-67, WR-68)', () => {
  it('WR-66 skips a section that holds a table and flags a run-up that is too long', async () => {
    const table = 'Các loại màng:\n\n| Loại | Dày |\n|---|---|\n| Tay | 15 |';
    expect(await findings('WR-66', input({ text: table }))).toHaveLength(0);
    expect(await findings('WR-66', input({ text: body(120) }))).toHaveLength(1);
  });

  it('WR-68 accepts an example in place of a number and ignores short paragraphs', async () => {
    expect(
      await findings('WR-68', input({ text: `${body(60)} ví dụ pallet.` })),
    ).toHaveLength(0);
    expect(await findings('WR-68', input({ text: body(20) }))).toHaveLength(0);
    expect(
      await findings(
        'WR-68',
        input({ text: `${body(60)}. Chẳng hạn, pallet gỗ.` }),
      ),
    ).toHaveLength(0);
  });
});

const cartonDefinition = [
  'Carton là vật liệu giấy ghép từ lớp giấy phẳng và lớp giấy sóng, dùng làm bao bì bảo vệ hàng khi vận chuyển hoặc lưu trữ. Lớp giấy sóng nằm giữa các lớp giấy phẳng, góp phần tạo độ cứng và giữ form cho hộp. Nhờ cấu trúc này, carton có thể được gia công thành nhiều dạng bao bì.',
  'Tấm carton là nguyên liệu dạng phẳng sau khi các lớp giấy được ghép lại. Từ tấm này, nhà sản xuất cắt, tạo nếp gấp và dán để thành thùng hoặc hộp carton có hình dạng hoàn chỉnh. Tấm carton là vật liệu đầu vào, còn thùng hoặc hộp carton là sản phẩm đã tạo hình để đóng hàng.',
];

it('WR-50 accepts article 49 comparison terms and ignores markdown rows', async () => {
  const row = '| Carton 3 lớp | Hai lớp giấy phẳng, một lớp sóng | Quần áo, phụ kiện, đồ gia dụng nhỏ, thực phẩm khô | Hàng nhỏ gọn, trọng lượng nhẹ |';
  const section = ['Carton 3 lớp và carton 5 lớp khác nhau ở số lớp giấy và cấu tạo sóng.',
    ...Array<string>(5).fill('Carton 5 lớp có thêm lớp giấy phẳng và lớp sóng.'),
    cartonDefinition[1], Array<string>(5).fill(row).join('\n')].join('\n\n');
  const base = input({ text: section, terms: [['carton 3 lớp', 'carton 5 lớp']] });
  expect(await findings('WR-50', { ...base, draft: { ...base.draft, focusKeyword: 'carton' } })).toEqual([]);
  expect(await findings('WR-50', input({ text: section, terms: [['hàng nhỏ gọn']] }))).toEqual([]);
});

it('WR-50 still catches four mentions of a long focus keyword in one paragraph', async () => {
  const phrase = 'túi giấy đựng quà Tết';
  const base = input({ text: ['Chọn', 'Xem', 'Đặt', 'Mua'].map((verb) => verb + ' ' + phrase + ' theo nhu cầu.').join(' ') });
  expect(await findings('WR-50', { ...base, draft: { ...base.draft, focusKeyword: phrase } })).toHaveLength(1);
});

it('WR-68 accepts article 49 definitions and the first intro paragraph', async () => {
  const base = introOf(body(60) + '\n\n' + body(60));
  base.draft.sections = [{
    heading: 'Carton là gì và có cấu tạo ra sao?', level: 2, text: cartonDefinition.join('\n\n'),
  }];
  expect(await findings('WR-68', base)).toHaveLength(1);
});

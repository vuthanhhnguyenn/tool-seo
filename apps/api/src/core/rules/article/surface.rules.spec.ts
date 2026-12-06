import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleDraft } from './article.type';
import { surfaceRules } from './surface.rules';

const cfg = loadRuleConfig();
const filler =
  'Màng PE quấn tay dày 17 µm, khổ 50 cm, phù hợp đóng hàng cho shop online.';

function draftFrom(input: string | Partial<ArticleDraft>): ArticleDraft {
  const base: ArticleDraft = {
    title: 'Màng PE quấn tay',
    meta: '',
    slug: 'mang-pe',
    focusKeyword: 'màng PE',
    secondary: {},
    intro: '',
    sections: [{ heading: 'Thông số', level: 2, text: '', sourceIds: ['c1'] }],
  };
  if (typeof input === 'string')
    return { ...base, sections: [{ ...base.sections[0], text: input }] };
  return { ...base, ...input };
}

const longBody =
  'Cuộn dài 300 mét, lõi giấy chắc. '.repeat(40) + 'Chọn màng PE theo khổ.';

const cases: [string, string | Partial<ArticleDraft>, boolean][] = [
  ['WR-04', 'Màng PE bền ✅', false],
  ['WR-04', filler, true],
  ['WR-05', 'Trong bài viết này, Hupuna giới thiệu màng PE.', false],
  ['WR-05', filler, true],
  ['WR-06', 'Màng **PE** có **khổ** 50 cm.', false],
  ['WR-06', 'Màng **PE** có khổ 50 cm.', true],
  ['WR-08', 'Tóm lại, màng PE rất bền.', false],
  ['WR-08', filler, true],
  ['WR-09', 'Màng PE — loại phổ biến.', false],
  ['WR-09', 'Mã PE-50 khổ 10-20 cm.', true],
  [
    'WR-10',
    'Màng không chỉ dai mà còn trong. Nó không những rẻ mà còn bền.',
    false,
  ],
  ['WR-10', 'Màng không chỉ dai mà còn trong.', true],
  [
    'WR-13',
    'Màng dày mười bảy micromet. Cuộn dài ba trăm mét. Lõi giấy rất chắc. Khổ rộng năm mươi.',
    false,
  ],
  [
    'WR-13',
    'Màng dày. Cuộn dài ba trăm mét, lõi giấy chắc, quấn được nhiều thùng hàng nặng trong kho. Khổ 50. Dùng cho shop.',
    true,
  ],
  ['WR-14', 'Đây là loại màng tốt nhất.', false],
  ['WR-14', 'Nên mua ít nhất 3 cuộn. Màng nhất định phải kín.', true],
  ['WR-16', 'Chúng tôi giao hàng.', false],
  ['WR-16', 'Hupuna giao hàng cho bạn.', true],
  [
    'WR-17',
    {
      intro: 'Cuộn dài 300 mét.',
      sections: [
        { heading: 'A', level: 2, text: 'Lõi giấy chắc.', sourceIds: [] },
      ],
    },
    false,
  ],
  [
    'WR-17',
    {
      intro: 'Màng PE dày 17 µm.',
      sections: [{ heading: 'A', level: 2, text: longBody, sourceIds: [] }],
    },
    true,
  ],
  ['WR-23', 'Câu một. Câu hai. Câu ba. Câu bốn. Câu năm.', false],
  ['WR-23', filler, true],
  ['WR-27', 'Theo thống kê, màng PE bán chạy.', false],
  ['WR-27', filler, true],
  ['WR-31', 'Xem https://x.vn để biết thêm.', false],
  ['WR-31', filler, true],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong. Ngoài ra, màng rẻ.', false],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong.', true],
  ['WR-35', 'Màng PE đóng vai trò là lớp bảo vệ.', false],
  ['WR-35', 'Màng PE là lớp bảo vệ.', true],
  ['WR-38', 'Hướng dẫn từ A đến Z về màng PE.', false],
  ['WR-38', 'Khổ màng từ 30 đến 50 cm.', true],
  ['WR-39', 'Màng dai. Màng trong. Màng rẻ.', false],
  ['WR-39', 'Màng dai. Màng trong. Cuộn dài.', true],
  ['WR-41', 'Chắc chắn rồi! Màng PE dày 17 µm.', false],
  ['WR-41', filler, true],
  ['WR-45', 'Suy cho cùng, đóng gói là chuyện chi phí.', false],
  ['WR-45', filler, true],
  ['WR-48', 'Màng PE đánh dấu bước ngoặt của ngành.', false],
  ['WR-48', filler, true],
  [
    'WR-49',
    {
      secondary: { 'Thông số': ['khổ màng'] },
      sections: [
        { heading: 'Thông số', level: 2, text: 'Dày 17 µm.', sourceIds: [] },
      ],
    },
    false,
  ],
  [
    'WR-49',
    {
      secondary: { 'Thông số': ['khổ màng'] },
      sections: [
        {
          heading: 'Thông số',
          level: 2,
          text: 'Khổ màng 50 cm.',
          sourceIds: [],
        },
      ],
    },
    true,
  ],
  ['WR-50', 'Màng PE dai, màng PE trong, màng PE rẻ.', false],
  ['WR-50', 'Màng PE dai và trong.', true],
  ['G-09', 'Hàng của Acme kém hơn.', false],
  ['G-09', filler, true],
  ['G-16', 'Gọi 0912 345 678 để đặt.', false],
  ['G-16', 'Liên hệ Hupuna để đặt hàng.', true],
];

const cfgWithCompetitor = { ...cfg, competitors: ['Acme'] };
const onlyRule = (id: string) => surfaceRules.filter((r) => r.id === id);

describe('surface rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, input, ok) => {
    const r = await runRules(onlyRule(id), draftFrom(input), cfgWithCompetitor);
    expect({ id, passed: r.passed, findings: r.findings }).toMatchObject({
      id,
      passed: ok,
    });
  });

  it('every surface rule has one passing and one failing case', () => {
    for (const r of surfaceRules) {
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
    }
  });

  it('every finding carries a quote of at most 20 words', async () => {
    for (const [id, input, ok] of cases) {
      if (ok) continue;
      const r = await runRules(
        onlyRule(id),
        draftFrom(input),
        cfgWithCompetitor,
      );
      for (const f of r.findings) {
        if (id === 'WR-17' || id === 'WR-49') continue; // absence rules have nothing to quote
        expect([
          id,
          (f.quote ?? '').split(/\s+/).length <= 20 && !!f.quote,
        ]).toEqual([id, true]);
      }
    }
  });
});

describe('WR-14 on picking sizes', () => {
  const run = async (text: string) =>
    (
      await runRules(
        surfaceRules.filter((r) => r.id === 'WR-14'),
        draftFrom(text),
        cfg,
      )
    ).findings;

  it.each([
    'Món nặng nhất của từng thùng nên xếp vào dòng nào.',
    'Cỡ 62x62x40 là cỡ lớn nhất của dòng này.',
    'Thùng 3 lớp có nhiều cỡ, nhỏ nhất là 40x20x20.',
  ])('allows %s', async (text) => expect(await run(text)).toEqual([]));

  it('still flags a boast', async () =>
    expect(await run('Hupuna là xưởng lớn nhất miền Bắc.')).toHaveLength(1));
});

import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleDraft } from './article.type';
import type { ArticleCheckInput } from './structure.rules';
import { surfaceRules } from './surface.rules';

const cfg = loadRuleConfig();
const filler =
  'Màng PE quấn tay dày 17 µm, khổ 50 cm, phù hợp đóng hàng cho shop online.';

type SurfaceCaseInput = Partial<Omit<ArticleCheckInput, 'draft'>> & {
  draft?: Partial<ArticleDraft>;
};

function inputFrom(input: string | SurfaceCaseInput): ArticleCheckInput {
  const base: ArticleCheckInput = {
    draft: {
      title: 'Màng PE quấn tay',
      meta: '',
      slug: 'mang-pe',
      focusKeyword: 'màng PE',
      secondary: {},
      intro: '',
      sections: [{ heading: 'Thông số', level: 2, text: '' }],
    },
    facts: '',
    catalogText: '',
    terms: [[]],
    longTail: [],
    competitorTexts: [],
  };
  if (typeof input === 'string')
    return {
      ...base,
      draft: {
        ...base.draft,
        sections: [{ ...base.draft.sections[0], text: input }],
      },
    };
  return {
    ...base,
    ...input,
    draft: { ...base.draft, ...input.draft },
  };
}

const longBody =
  'Cuộn dài 300 mét, lõi giấy chắc. '.repeat(40) + 'Chọn màng PE theo khổ.';

const cases: [string, string | SurfaceCaseInput, boolean][] = [
  ['WR-04', 'Màng PE bền ✅', true],
  ['WR-04', filler, false],
  ['WR-05', 'Trong bài viết này, Hupuna giới thiệu màng PE.', true],
  ['WR-05', filler, false],
  ['WR-06', 'Màng **PE** có **khổ** 50 cm.', true],
  ['WR-06', 'Màng **PE** có khổ 50 cm.', false],
  ['WR-08', 'Tóm lại, màng PE rất bền.', true],
  ['WR-08', filler, false],
  ['WR-09', 'Màng PE — loại phổ biến.', true],
  ['WR-09', 'Mã PE-50 khổ 10-20 cm.', false],
  [
    'WR-10',
    'Màng không chỉ dai mà còn trong. Nó không những rẻ mà còn bền.',
    true,
  ],
  ['WR-10', 'Màng không chỉ dai mà còn trong.', false],
  ['WR-14', 'Đây là loại màng tốt nhất.', true],
  ['WR-14', 'Nên mua ít nhất 3 cuộn. Màng nhất định phải kín.', false],
  ['WR-16', 'Chúng tôi giao hàng.', true],
  ['WR-16', 'Hupuna giao hàng cho bạn.', false],
  [
    'WR-17',
    {
      draft: {
        intro: 'Cuộn dài 300 mét.',
        sections: [{ heading: 'A', level: 2, text: 'Lõi giấy chắc.' }],
      },
    },
    true,
  ],
  [
    'WR-17',
    {
      draft: {
        intro: 'Màng PE dày 17 µm.',
        sections: [{ heading: 'A', level: 2, text: longBody }],
      },
    },
    false,
  ],
  ['WR-23', 'Câu một. Câu hai. Câu ba. Câu bốn. Câu năm.', true],
  ['WR-23', filler, false],
  ['WR-27', 'Theo thống kê, màng PE bán chạy.', true],
  ['WR-27', filler, false],
  ['WR-31', 'Xem https://x.vn để biết thêm.', true],
  ['WR-31', filler, false],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong. Ngoài ra, màng rẻ.', true],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong.', false],
  ['WR-35', 'Màng PE đóng vai trò là lớp bảo vệ.', true],
  ['WR-35', 'Màng PE là lớp bảo vệ.', false],
  ['WR-38', 'Hướng dẫn từ A đến Z về màng PE.', true],
  ['WR-38', 'Khổ màng từ 30 đến 50 cm.', false],
  ['WR-39', 'Màng dai. Màng trong. Màng rẻ.', true],
  ['WR-39', 'Màng dai. Màng trong. Cuộn dài.', false],
  ['WR-41', 'Chắc chắn rồi! Màng PE dày 17 µm.', true],
  ['WR-41', filler, false],
  ['WR-45', 'Suy cho cùng, đóng gói là chuyện chi phí.', true],
  ['WR-45', filler, false],
  ['WR-48', 'Màng PE đánh dấu bước ngoặt của ngành.', true],
  ['WR-48', filler, false],
  [
    'WR-49',
    {
      draft: {
        secondary: { 'Thông số': ['khổ màng'] },
        sections: [{ heading: 'Thông số', level: 2, text: 'Dày 17 µm.' }],
      },
    },
    true,
  ],
  [
    'WR-49',
    {
      draft: {
        secondary: { 'Thông số': ['khổ màng'] },
        sections: [{ heading: 'Thông số', level: 2, text: 'Khổ màng 50 cm.' }],
      },
    },
    false,
  ],
  [
    'WR-65',
    {
      draft: {
        intro: 'Màng PE dày 17 µm.',
        sections: [{ heading: 'A', level: 2, text: longBody }],
      },
    },
    false,
  ],
  [
    'WR-65',
    {
      draft: {
        intro: 'Cuộn dài 300 mét.',
        sections: [
          {
            heading: 'A',
            level: 2,
            text: 'Cuộn dài 300 mét, lõi giấy chắc. '.repeat(40),
          },
        ],
      },
    },
    true,
  ],
  ['G-09', 'Hàng của Acme kém hơn.', true],
  ['G-09', filler, false],
  ['G-16', 'Gọi 0912 345 678 để đặt.', true],
  ['G-16', 'Liên hệ Hupuna để đặt hàng.', false],
];

const cfgWithCompetitor = { ...cfg, competitors: ['Acme'] };
const onlyRule = (id: string) => surfaceRules.filter((r) => r.id === id);

describe('surface rules', () => {
  it.each(cases)('%s case %# → findings=%s', async (id, input, expected) => {
    const r = await runRules(onlyRule(id), inputFrom(input), cfgWithCompetitor);
    expect([id, r.findings.length > 0]).toEqual([id, expected]);
  });

  it('every surface rule has one clean and one flagged case', () => {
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
    for (const [id, input, expected] of cases) {
      if (!expected) continue;
      const r = await runRules(
        onlyRule(id),
        inputFrom(input),
        cfgWithCompetitor,
      );
      for (const f of r.findings) {
        if (id === 'WR-17' || id === 'WR-49' || id === 'WR-65') continue; // absence rules have nothing to quote
        expect([
          id,
          (f.quote ?? '').split(/\s+/).length <= 20 && !!f.quote,
        ]).toEqual([id, true]);
      }
    }
  });
});

describe('WR-14: only listed superlatives, no bare "nhất"', () => {
  const run = async (text: string) =>
    (
      await runRules(
        surfaceRules.filter((r) => r.id === 'WR-14'),
        inputFrom(text),
        cfg,
      )
    ).findings;

  it.each([
    'Món nặng nhất của từng thùng nên xếp vào dòng nào.',
    'Cỡ 62x62x40 là cỡ lớn nhất của dòng này.',
    'Thùng 3 lớp có nhiều cỡ, nhỏ nhất là 40x20x20.',
    'Đây là lựa chọn phù hợp nhất cho shop nhỏ.',
    'Nhất là khi hàng dễ vỡ, bạn nên quấn hai lớp.',
  ])('allows %s', async (text) => expect(await run(text)).toEqual([]));

  it('flags "tốt nhất" as advice (W), not a block', async () => {
    const r = await run('Đây là loại màng tốt nhất.');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('W');
    expect(
      (
        await runRules(
          surfaceRules.filter((x) => x.id === 'WR-14'),
          inputFrom('Đây là loại màng tốt nhất.'),
          cfg,
        )
      ).passed,
    ).toBe(true);
  });
});

describe('WR-17: onpage position is blocking, density is not', () => {
  const run = async (i: SurfaceCaseInput) =>
    (
      await runRules(
        surfaceRules.filter((r) => r.id === 'WR-17'),
        inputFrom(i),
        cfg,
      )
    ).findings;

  it('blocks when the focus keyword is missing from the opening or the close', async () => {
    const r = await runRules(
      surfaceRules.filter((x) => x.id === 'WR-17'),
      inputFrom({
        draft: {
          intro: 'Cuộn dài 300 mét.',
          sections: [{ heading: 'A', level: 2, text: 'Lõi giấy chắc.' }],
        },
      }),
      cfg,
    );
    expect(r.passed).toBe(false);
    expect(r.findings.map((f) => f.level)).toEqual(['H', 'H']);
  });
  it('passes when the keyword opens and closes the article', async () =>
    expect(
      await run({
        draft: {
          intro: 'Màng PE dày 17 µm.',
          sections: [{ heading: 'A', level: 2, text: longBody }],
        },
      }),
    ).toEqual([]));
});

describe('WR-65: keyword density is advice', () => {
  it('warns below 0.5% without blocking', async () => {
    const r = await runRules(
      surfaceRules.filter((x) => x.id === 'WR-65'),
      inputFrom({
        draft: {
          intro: 'Cuộn dài 300 mét.',
          sections: [
            {
              heading: 'A',
              level: 2,
              text: 'Cuộn dài 300 mét, lõi giấy chắc. '.repeat(40),
            },
          ],
        },
      }),
      cfg,
    );
    expect(r.passed).toBe(true);
    expect(r.findings).toEqual([
      expect.objectContaining({ ruleId: 'WR-65', level: 'W' }),
    ]);
  });
});

describe('G-16: contact channels allowed when they are in the facts', () => {
  it('does not flag a phone the company info carries', async () => {
    const r = await runRules(
      surfaceRules.filter((x) => x.id === 'G-16'),
      inputFrom({
        draft: {
          sections: [
            { heading: 'A', level: 2, text: 'Gọi 0912 345 678 để đặt.' },
          ],
        },
        facts: 'Hotline Hupuna: 0912 345 678',
      }),
      cfg,
    );
    expect(r.findings).toEqual([]);
  });
});

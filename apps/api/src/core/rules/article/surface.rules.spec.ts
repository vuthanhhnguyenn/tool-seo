import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import { liveLinks, type ArticleDraft } from './article.type';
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

const threeLinks = [
  {
    sectionIndex: 0,
    anchor: 'hộp carton',
    url: 'https://x.vn/a/',
    kind: 'internal' as const,
  },
  {
    sectionIndex: 0,
    anchor: 'bảng giá hộp carton',
    url: 'https://x.vn/b/',
    kind: 'internal' as const,
  },
  {
    sectionIndex: 0,
    anchor: 'băng keo dán thùng',
    url: 'https://x.vn/c/',
    kind: 'internal' as const,
  },
];
const linkedDraft = {
  sections: [
    {
      heading: 'A',
      level: 2 as const,
      text: 'Hộp carton, bảng giá hộp carton, băng keo dán thùng.',
    },
  ],
};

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
    'Đây không phải là màng PE. Nó chứ không phải loại rẻ. Lõi không phải là giấy. Thùng không phải là nhựa.',
    true,
  ],
  [
    'WR-10',
    'Màng không chỉ dai mà còn trong. Nó không những rẻ mà còn bền.',
    false,
  ],
  ['WR-14', 'Đây là loại màng số 1.', true],
  [
    'WR-74',
    'Màng PE vượt trội, chất lượng cao, mang đến độ bền tốt nhất. '.repeat(40),
    true,
  ],
  [
    'WR-74',
    'Màng PE dày 17 µm, khổ 50 cm. '.repeat(60) +
      'Loại này vượt trội về độ dai.',
    false,
  ],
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
  ['WR-31', 'Liên hệ kho@example.com để nhận tài liệu.', false],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong. Ngoài ra, màng rẻ.', true],
  ['WR-34', 'Màng dai. Ngoài ra, màng trong.', false],
  ['WR-35', 'Màng PE đóng vai trò là lớp bảo vệ.', true],
  ['WR-35', 'Màng PE là lớp bảo vệ.', false],
  ['WR-38', 'Hướng dẫn từ A đến Z về màng PE.', true],
  ['WR-38', 'Khổ màng từ 30 đến 50 cm.', false],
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
        focusKeyword: 'màng PE quấn tay',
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
  ['WR-73', 'Trên thực tế, màng PE thường có thể khá bền.', true],
  ['WR-73', filler, false],
  ['G-09', 'Hàng của Acme kém hơn.', true],
  ['G-09', filler, false],
  ['G-16', 'Gọi 0912 345 678 để đặt.', true],
  ['G-16', 'Liên hệ Hupuna để đặt hàng.', false],
  ['WR-69', { links: [] }, true],
  ['WR-69', { links: threeLinks, draft: linkedDraft }, false],
  [
    'WR-70',
    { links: [...threeLinks, { ...threeLinks[0] }], draft: linkedDraft },
    true,
  ],
  ['WR-70', { links: threeLinks, draft: linkedDraft }, false],
  [
    'WR-71',
    {
      links: [
        ...threeLinks,
        { ...threeLinks[0], anchor: 'Tại đây', url: 'https://x.vn/z/' },
      ],
      draft: {
        sections: [
          {
            heading: 'A',
            level: 2,
            text: 'Hộp carton, bảng giá hộp carton, băng keo dán thùng. Bấm Tại đây.',
          },
        ],
      },
    },
    true,
  ],
  ['WR-71', { links: threeLinks, draft: linkedDraft }, false],
];

const cfgWithCompetitor = { ...cfg, competitors: ['Acme'] };
const onlyRule = (id: string) => surfaceRules.filter((r) => r.id === id);

describe('surface rules', () => {
  it.each(cases)('%s case %# → findings=%s', async (id, input, expected) => {
    const r = await runRules(onlyRule(id), inputFrom(input), cfgWithCompetitor);
    expect([id, r.findings.length > 0]).toEqual([id, expected]);
  });

  it('WR-23 counts sentences per bullet line, not per whole list', async () => {
    const list =
      '- Câu một. Câu hai.\n- Câu ba. Câu bốn.\n- Câu năm. Câu sáu.\n- Câu bảy. Câu tám.';
    const r = await runRules(
      onlyRule('WR-23'),
      inputFrom(list),
      cfgWithCompetitor,
    );
    expect(r.findings).toHaveLength(0);
  });

  it('WR-23 does not read a table as one long sentence', async () => {
    const row = `| ${'ô '.repeat(20)}| ${'ô '.repeat(20)}|`;
    const r = await runRules(
      onlyRule('WR-23'),
      inputFrom(`${row}\n${row}`),
      cfgWithCompetitor,
    );
    expect(r.findings).toHaveLength(0);
  });

  it('WR-09 allows a number range', async () => {
    const r = await runRules(
      onlyRule('WR-09'),
      inputFrom('Cộng thêm 5–10mm mỗi chiều.'),
      cfgWithCompetitor,
    );
    expect(r.findings).toHaveLength(0);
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
        if (
          id === 'WR-17' ||
          id === 'WR-49' ||
          id === 'WR-65' ||
          id === 'WR-69'
        )
          continue; // absence rules have nothing to quote
        expect([
          id,
          (f.quote ?? '').split(/\s+/).length <= 20 && !!f.quote,
        ]).toEqual([id, true]);
      }
    }
  });
});

describe('sales voice: allowed like top pages, capped by density', () => {
  const extra: [string, string | SurfaceCaseInput, boolean][] = [
    [
      'WR-10',
      'Màng không chỉ dai mà còn trong. Nó không những rẻ mà còn bền. Lõi không chỉ chắc mà còn nhẹ.',
      false,
    ],
    ['WR-14', 'Đây là loại màng tốt nhất.', false],
    ['WR-74', 'Màng vượt trội, chất lượng cao, tốt nhất, hoàn hảo.', false],
    [
      'WR-05',
      {
        draft: {
          intro:
            'Màng PE quấn tay dày 17 µm.\n\nTrong bài viết này, Hupuna đi qua cách chọn màng.',
        },
      },
      false,
    ],
  ];
  it.each(extra)('%s case %# → findings=%s', async (id, input, expected) => {
    const r = await runRules(onlyRule(id), inputFrom(input), cfgWithCompetitor);
    expect([id, r.findings.length > 0]).toEqual([id, expected]);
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

  it('accepts article 49 packing advice but detects a second, actual claim', async () => {
    const advice = 'Với hàng dễ vỡ, tính thêm khoảng trống cho vật liệu chèn thay vì chọn hộp vừa khít tuyệt đối.';
    expect(await run(advice)).toEqual([]);
    expect(await run(advice + ' Bảo đảm an toàn tuyệt đối.')).toHaveLength(1);
  });

  it.each([
    'Món nặng nhất của từng thùng nên xếp vào dòng nào.',
    'Cỡ 62x62x40 là cỡ lớn nhất của dòng này.',
    'Thùng 3 lớp có nhiều cỡ, nhỏ nhất là 40x20x20.',
    'Đây là lựa chọn phù hợp nhất cho shop nhỏ.',
    'Nhất là khi hàng dễ vỡ, bạn nên quấn hai lớp.',
  ])('allows %s', async (text) => expect(await run(text)).toEqual([]));

  it('flags "số 1" as advice (W), not a block', async () => {
    const r = await run('Đây là loại màng số 1.');
    expect(r).toHaveLength(1);
    expect(r[0]?.level).toBe('W');
    expect(
      (
        await runRules(
          surfaceRules.filter((x) => x.id === 'WR-14'),
          inputFrom('Đây là loại màng số 1.'),
          cfg,
        )
      ).passed,
    ).toBe(true);
  });
});

describe('WR-17: keyword placement is advisory', () => {
  const run = async (i: SurfaceCaseInput) =>
    (
      await runRules(
        surfaceRules.filter((r) => r.id === 'WR-17'),
        inputFrom(i),
        cfg,
      )
    ).findings;

  it('warns when the focus keyword is missing from the opening or the close', async () => {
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
    expect(r.passed).toBe(true);
    expect(r.findings.map((f) => f.level)).toEqual(['W', 'W']);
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
  it('skips a short focus keyword in article 49 and still flags a stuffed long keyword', async () => {
    const rule = surfaceRules.filter((x) => x.id === 'WR-65');
    const intro = 'Carton 3 lớp và carton 5 lớp khác nhau ở số lớp giấy và cấu tạo sóng.';
    const carton = inputFrom({ draft: { focusKeyword: 'carton', intro } });
    const phrase = 'túi giấy đựng quà Tết';
    const stuffed = inputFrom({ draft: { focusKeyword: phrase, intro: (phrase + '. ').repeat(4) } });
    expect((await runRules(rule, carton, cfg)).findings).toEqual([]);
    expect((await runRules(rule, stuffed, cfg)).findings).toHaveLength(1);
    const table = ('| ' + phrase + ' | Giấy kraft |\n').repeat(8);
    const normal = inputFrom({ draft: {
      focusKeyword: phrase, intro: phrase + '. ' + ('Chọn cỡ theo hộp quà. '.repeat(16) + phrase + '. ').repeat(5) + '\n\n' + table,
    } });
    expect((await runRules(rule, normal, cfg)).findings).toEqual([]);
  });

  it('warns below 0.5% without blocking', async () => {
    const r = await runRules(
      surfaceRules.filter((x) => x.id === 'WR-65'),
      inputFrom({
        draft: {
          focusKeyword: 'màng PE quấn tay',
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

describe('link rules (W): WR-69 few internal links, WR-70 repeated URL, WR-71 empty anchor', () => {
  const ids = ['WR-69', 'WR-70', 'WR-71'];
  const body =
    'Chọn hộp carton theo hàng. Xem bảng giá hộp carton và băng keo dán thùng.';
  const link = (
    anchor: string,
    url: string,
    kind: 'internal' | 'external' = 'internal',
  ) => ({
    sectionIndex: 0,
    anchor,
    url,
    kind,
  });
  const run = async (links: ReturnType<typeof link>[], text = body) =>
    (
      await runRules(
        surfaceRules.filter((x) => ids.includes(x.id)),
        inputFrom({
          draft: { sections: [{ heading: 'A', level: 2, text }] },
          links,
        }),
        cfg,
      )
    ).findings;
  const three = [
    link('hộp carton', 'https://x.vn/a/'),
    link('bảng giá hộp carton', 'https://x.vn/b/'),
    link('băng keo dán thùng', 'https://x.vn/c/'),
  ];

  it('keeps only links whose anchor is still in its section', () => {
    const draft = inputFrom(body).draft;
    expect(
      liveLinks(draft, [...three, link('đã bị sửa mất', 'https://x.vn/d/')]),
    ).toEqual(three);
    expect(liveLinks(draft, [{ ...three[0], sectionIndex: 5 }])).toEqual([]);
  });
  it('WR-69 asks for three internal links, external ones do not count', async () => {
    expect((await run(three)).map((f) => f.ruleId)).toEqual([]);
    const two = [
      ...three.slice(0, 2),
      link('băng keo dán thùng', 'https://y.vn/', 'external'),
    ];
    expect((await run(two)).map((f) => [f.ruleId, f.level])).toEqual([
      ['WR-69', 'W'],
    ]);
    expect((await run([])).map((f) => f.ruleId)).toEqual(['WR-69']);
  });
  it('WR-70 flags a URL used twice', async () => {
    const twice = [...three, link('hộp carton', 'https://x.vn/a/')];
    expect((await run(twice)).map((f) => f.ruleId)).toEqual(['WR-70']);
  });
  it('WR-71 flags a generic anchor, accents and case ignored', async () => {
    const text = body + ' Bấm Tại đây để xem.';
    const bad = [...three, link('Tại đây', 'https://x.vn/e/')];
    expect((await run(bad, text)).map((f) => f.ruleId)).toEqual(['WR-71']);
    expect(
      (
        await run(
          [...three, link('TAI DAY', 'https://x.vn/e/')],
          text.replace('Tại đây', 'TAI DAY'),
        )
      ).map((f) => f.ruleId),
    ).toEqual(['WR-71']);
  });
  it('ignores a stale link everywhere', async () => {
    const stale = [...three, link('cụm đã sửa', 'https://x.vn/a/')];
    expect((await run(stale)).map((f) => f.ruleId)).toEqual([]);
  });
  it('leaves every older rule exactly as it was with or without links', async () => {
    const old = surfaceRules.filter((x) => !ids.includes(x.id));
    const a = await runRules(old, inputFrom(body), cfg);
    const b = await runRules(
      old,
      inputFrom({
        draft: { sections: [{ heading: 'A', level: 2, text: body }] },
        links: three,
      }),
      cfg,
    );
    expect(b.findings).toEqual(a.findings);
  });

  it('WR-73 warns on layered hedging in one sentence without false positives on single hedge', async () => {
    const wr73 = surfaceRules.filter((x) => x.id === 'WR-73');
    const layered = await runRules(
      wr73,
      inputFrom('Trên thực tế, màng PE thường có thể khá bền khi quấn pallet.'),
      cfg,
    );
    expect(layered.findings.map((f) => [f.ruleId, f.level])).toEqual([
      ['WR-73', 'W'],
    ]);

    const clean = await runRules(
      wr73,
      inputFrom('Màng PE có thể chịu lực kéo tốt khi quấn hàng nặng.'),
      cfg,
    );
    expect(clean.findings).toEqual([]);
  });

  it('catches newly added superlatives, structures and banned phrases', async () => {
    const wr14 = surfaceRules.filter((x) => x.id === 'WR-14');
    const wr35 = surfaceRules.filter((x) => x.id === 'WR-35');
    const wr08 = surfaceRules.filter((x) => x.id === 'WR-08');

    expect(
      (await runRules(wr14, inputFrom('Đây là xưởng in uy tín nhất.'), cfg))
        .findings,
    ).toHaveLength(1);
    expect(
      (await runRules(wr35, inputFrom('Hộp mang trong mình vẻ tinh tế.'), cfg))
        .findings,
    ).toHaveLength(1);
    expect(
      (
        await runRules(
          wr08,
          inputFrom('Hộp giấy là điểm đến lý tưởng.'),
          cfg,
        )
      ).findings,
    ).toHaveLength(1);
  });
});

describe('intro lead-in exemption covers only the last intro sentence', () => {
  it('still flags a banned opener before the lead-in', async () => {
    const r = await runRules(
      onlyRule('WR-08'),
      inputFrom({
        draft: {
          intro:
            'Trong thời đại ngày nay, túi giấy rất cần. Bài viết dưới đây đi qua cách chọn.',
        },
      }),
      cfgWithCompetitor,
    );
    const messages = r.findings.map((f) => f.message).join(' ');
    expect(messages).toContain('trong thời đại ngày nay');
    expect(messages).not.toContain('bài viết dưới đây');
  });
});

describe('intro lead-in exemption needs an actual lead-in', () => {
  const run = async (intro: string) =>
    (
      await runRules(
        onlyRule('WR-08'),
        inputFrom({ draft: { intro } }),
        cfgWithCompetitor,
      )
    ).findings
      .map((f) => f.message)
      .join(' ');

  it('still flags a banned phrase in an ordinary last sentence', async () => {
    expect(await run('Túi giấy quan trọng hơn bao giờ hết.')).toContain(
      'hơn bao giờ hết',
    );
  });

  it('exempts only the opener, not the rest of the lead-in', async () => {
    const messages = await run(
      'Túi giấy có nhiều cỡ. Bài viết dưới đây, Hupuna nói vì sao túi quan trọng hơn bao giờ hết.',
    );
    expect(messages).toContain('hơn bao giờ hết');
    expect(messages).not.toContain('bài viết dưới đây');
  });
});

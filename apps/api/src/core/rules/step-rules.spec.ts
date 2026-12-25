import type { Level } from './engine/types';
import { runRules } from './engine/runner';
import { sourceRules } from './article/source.rules';
import { structureRules } from './article/structure.rules';
import { styleRules } from './article/style.rules';
import { surfaceRules } from './article/surface.rules';
import { loadRuleConfig } from './config/rule-config';
import { type EditCheckInput, editRules } from './edit/edit.rules';
import { briefRules } from './outline/brief.rules';
import { outlineRules } from './outline/outline.rules';
import type {
  KeywordItem,
  Outline,
  OutlineCheckInput,
} from './outline/outline.type';
import { outlineStepRules } from './rule-sets';

const cfg = { ...loadRuleConfig(), competitors: ['Bao Bì ABC'] };

const articleAll = [
  ...surfaceRules,
  ...styleRules,
  ...structureRules,
  ...sourceRules,
];
const outlineAll = [...outlineRules, ...briefRules];

const outline: Outline = {
  titles: ['Màng PE là gì', 'Chọn màng PE', 'Thông số màng PE'],
  meta: 'Thông số màng PE',
  slug: 'mang-pe',
  focusKeyword: 'màng PE',
  faq: ['Màng PE là gì?', 'Màng PE dày bao nhiêu?', 'Màng PE dùng thế nào?'],
  reader: '',
  articleGoal: '',
  entities: [],
  sections: [
    {
      heading: 'Thông số',
      level: 2,
      angle: 'Mục này nêu thông số.',
      mustCover: ['độ dày', 'khổ rộng'],
      secondary: ['màng quấn'],
      terms: [],
      needsData: [],
      targetWords: 500,
      covers: ['i1'],
      differentiator: true,
    },
  ],
};

const brief = (
  b: Partial<OutlineCheckInput['brief']> = {},
  o: Partial<Outline> = {},
): OutlineCheckInput => ({
  outline: { ...outline, ...o },
  facts: '',
  catalogText: '',
  brief: {
    intent: 'informational',
    pageType: 'blog',
    requiredIdeas: [{ id: 'i1', text: 'độ dày' }],
    paa: outline.faq,
    secondaryKeywords: ['màng quấn'],
    competitorWordCounts: [480, 500, 520],
    usedFocusKeywords: [],
    lockedHeadings: [],
    hasContactChannel: false,
    keywordSet: { longTail: [], lsi: [], semantic: [] },
    competitorHeadings: [],
    facts: '',
    ...b,
  },
});
const section = (x: object): Partial<Outline> => ({
  sections: [{ ...outline.sections[0], ...x }],
});
const kw = (
  keyword: string,
  volume: number | null,
  source: KeywordItem['source'] = 'paa',
): KeywordItem => ({
  keyword,
  source,
  volume,
});

describe('the v2 rule tiers (spec §7)', () => {
  it('drops the removed rules from the article and outline sets', () => {
    for (const id of [
      'WR-02',
      'WR-13',
      'WR-15',
      'WR-20',
      'WR-22',
      'WR-37',
      'G-02',
      'G-10',
    ])
      expect([id, articleAll.some((r) => r.id === id)]).toEqual([id, false]);
    for (const id of ['OL-21', 'G-02'])
      expect([id, outlineAll.some((r) => r.id === id)]).toEqual([id, false]);
  });

  const ARTICLE_LEVELS: [string, Level][] = [
    ['WR-01', 'H'],
    ['WR-17', 'W'],
    ['WR-18', 'H'],
    ['WR-24', 'H'],
    ['WR-31', 'W'],
    ['WR-60', 'H'],
    ['WR-61', 'H'],
    ['G-01', 'H'],
    ['G-09', 'H'],
    ['G-16', 'H'],
    ['G-20', 'H'],
    ['WR-03', 'W'],
    ['WR-04', 'W'],
    ['WR-05', 'W'],
    ['WR-06', 'W'],
    ['WR-07', 'W'],
    ['WR-08', 'W'],
    ['WR-09', 'W'],
    ['WR-10', 'W'],
    ['WR-12', 'W'],
    ['WR-14', 'W'],
    ['WR-16', 'W'],
    ['WR-21', 'W'],
    ['WR-23', 'W'],
    ['WR-26', 'W'],
    ['WR-27', 'W'],
    ['WR-28', 'W'],
    ['WR-29', 'W'],
    ['WR-32', 'W'],
    ['WR-34', 'W'],
    ['WR-35', 'W'],
    ['WR-38', 'W'],
    ['WR-41', 'W'],
    ['WR-44', 'W'],
    ['WR-45', 'W'],
    ['WR-48', 'W'],
    ['WR-49', 'W'],
    ['WR-50', 'W'],
    ['WR-62', 'W'],
    ['WR-63', 'W'],
    ['WR-64', 'W'],
    ['WR-65', 'W'],
    ['WR-66', 'W'],
    ['WR-67', 'W'],
    ['WR-68', 'W'],
    ['G-11', 'W'],
    ['G-19', 'W'],
  ];
  it.each(ARTICLE_LEVELS)('%s defaults to %s', (id, level) =>
    expect([id, articleAll.find((r) => r.id === id)?.level]).toEqual([
      id,
      level,
    ]),
  );

  const OUTLINE_LEVELS: [string, Level][] = [
    ['OL-01', 'W'],
    ['OL-03', 'W'],
    ['OL-10', 'W'],
    ['G-01', 'H'],
    ['G-07', 'H'],
    ['G-09', 'H'],
    ['OL-02', 'W'],
    ['OL-04', 'W'],
    ['OL-07', 'W'],
    ['OL-08', 'W'],
    ['OL-11', 'W'],
    ['OL-12', 'W'],
    ['OL-13', 'W'],
    ['OL-14', 'W'],
    ['OL-15', 'W'],
    ['OL-16', 'W'],
    ['OL-17', 'W'],
    ['OL-18', 'W'],
    ['OL-19', 'W'],
    ['OL-20', 'W'],
    ['OL-23', 'W'],
    ['OL-24', 'W'],
    ['OL-25', 'W'],
    ['OL-26', 'W'],
    ['OL-27', 'W'],
    ['G-14', 'W'],
  ];
  it.each(OUTLINE_LEVELS)('%s defaults to %s', (id, level) =>
    expect([id, outlineAll.find((r) => r.id === id)?.level]).toEqual([
      id,
      level,
    ]),
  );
});

describe('brief rules', () => {
  const findings = async (id: string, i: OutlineCheckInput) =>
    (
      await runRules(
        briefRules.filter((r) => r.id === id),
        i,
        cfg,
      )
    ).findings;

  const longTail = (items: KeywordItem[]) => ({
    longTail: items,
    lsi: [],
    semantic: [],
  });

  const briefCases: [string, OutlineCheckInput, boolean][] = [
    ['OL-02', brief(), false],
    ['OL-02', brief({}, { titles: ['Màng PE tốt nhất 2026', 'b', 'c'] }), true],
    ['OL-07', brief(), false],
    ['OL-07', brief({ requiredIdeas: [{ id: 'i9', text: 'bảo quản' }] }), true],
    ['OL-08', brief(), false],
    ['OL-08', brief({}, section({ differentiator: false })), true],
    ['OL-10', brief(), false],
    ['OL-10', brief({}, { faq: ['Câu tự nghĩ?'] }), true],
    ['OL-27', brief(), false],
    [
      'OL-27',
      brief({ intent: 'commercial', intents: ['commercial', 'transactional'] }),
      true,
    ],
    ['OL-26', brief(), false],
    [
      'OL-26',
      brief({}, { meta: 'Màng PE các loại, khám phá ngay để chọn đúng.' }),
      true,
    ],
    ['OL-25', brief(), false],
    [
      'OL-25',
      brief(
        {},
        {
          sections: [
            {
              ...outline.sections[0],
              heading: 'A',
              mustCover: ['Chọn đường kính lõi theo quấn tay hay máy'],
            },
            {
              ...outline.sections[0],
              heading: 'B',
              mustCover: ['Lõi phi 52 dùng cho quấn tay'],
            },
          ],
        },
      ),
      true,
    ],
    ['OL-11', brief(), false],
    ['OL-11', brief({}, section({ heading: 'Kết luận' })), true],
    ['OL-16', brief(), false],
    ['OL-16', brief({ competitorWordCounts: [2000] }), true],
    ['OL-18', brief(), false],
    ['OL-18', brief({}, section({ heading: 'Bí quyết chọn màng' })), true],
    ['OL-20', brief(), false],
    [
      'OL-20',
      brief({ usedFocusKeywords: [{ keyword: 'Màng PE', url: '/cu' }] }),
      true,
    ],
    [
      'OL-24',
      brief({
        keywordSet: longTail([
          kw('màng pe quấn pallet giá bao nhiêu', 90),
          kw('cách quấn màng pe cho thùng nặng', 50),
        ]),
      }),
      true,
    ],
    [
      'OL-24',
      brief(
        {
          keywordSet: longTail([
            kw('màng pe quấn pallet giá bao nhiêu', 90),
            kw('cách quấn màng pe cho thùng nặng', 50),
          ]),
        },
        section({
          secondary: [
            'màng pe quấn pallet giá bao nhiêu',
            'cách quấn màng pe cho thùng nặng',
          ],
        }),
      ),
      false,
    ],
    ['G-01', brief(), false],
    ['G-01', brief({}, { meta: 'Cam kết giao hàng' }), true],
    ['G-07', brief(), false],
    ['G-07', brief({ lockedHeadings: ['Bảng giá'] }), true],
    ['G-09', brief(), false],
    ['G-09', brief({}, { meta: 'Hơn Bao Bì ABC' }), true],
    ['G-14', brief(), false],
    ['G-14', brief({ secondaryKeywords: [] }), true],
  ];

  it.each(briefCases)('%s case %# → findings=%s', async (id, i, expected) =>
    expect([id, (await findings(id, i)).length > 0]).toEqual([id, expected]),
  );
  it.each([
    ['Kết luận chung', true],
    ['Kết luận: chọn màng theo trọng lượng hàng', false],
  ])('OL-11 on the closing heading "%s": %s', async (heading, flagged) => {
    const { findings } = await runRules(
      briefRules,
      brief({}, section({ heading })),
      loadRuleConfig(),
    );
    expect(findings.some((f) => f.ruleId === 'OL-11')).toBe(flagged);
  });

  it('every brief rule has one clean and one flagged case', () => {
    for (const r of briefRules)
      expect([
        r.id,
        briefCases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
  });

  it('OL-07 stays quiet when there is no competitor run', async () => {
    expect(await findings('OL-07', brief({ requiredIdeas: [] }))).toEqual([]);
  });
  it('OL-07 names each uncovered idea', async () => {
    const r = await findings(
      'OL-07',
      brief({ requiredIdeas: [{ id: 'Y1', text: 'phân loại sóng' }] }),
    );
    expect(r.map((f) => f.message)).toEqual([
      'Ý bắt buộc "Y1" chưa gán vào mục nào',
    ]);
  });
  it('OL-24 lists the top long-tail keywords no section carries', async () => {
    const items = [
      kw('màng pe quấn pallet giá bao nhiêu', 90),
      kw('cách quấn màng pe cho thùng nặng', 50),
    ];
    const r = await findings('OL-24', brief({ keywordSet: longTail(items) }));
    expect(r).toHaveLength(1);
    expect(r[0]?.message).toContain('màng pe quấn pallet giá bao nhiêu');
    expect(r[0]?.message).toContain('cách quấn màng pe cho thùng nặng');
  });
  it('OL-10 only advises, whatever the PAA says', async () => {
    const r = await runRules(
      briefRules.filter((x) => x.id === 'OL-10'),
      brief({ paa: [] }, { faq: ['Câu tự nghĩ?'] }),
      cfg,
    );
    expect(r.passed).toBe(true);
    expect(r.findings.length).toBeGreaterThan(0);
    expect(r.findings.every((f) => f.level === 'W')).toBe(true);
  });
  it('OL-25 flags two sections that both have to say the same thing', async () => {
    const twin = (heading: string, mustCover: string[]) => ({
      ...outline.sections[0],
      heading,
      mustCover,
    });
    const overlapping = brief(
      {},
      {
        sections: [
          twin('Tiêu chí chọn', ['Chọn đường kính lõi theo quấn tay hay máy']),
          twin('Quấn tay và quấn pallet', ['Lõi phi 52 dùng cho quấn tay']),
        ],
      },
    );
    const r = await findings('OL-25', overlapping);
    expect(r).toHaveLength(1);
    expect(r[0]?.message).toContain('Tiêu chí chọn');
    expect(r[0]?.message).toContain('Quấn tay và quấn pallet');
    const distinct = brief(
      {},
      {
        sections: [
          twin('Độ dày', ['Độ dày từ 20 đến 28 mic']),
          twin('Giá', ['Giá theo định lượng và khổ rộng']),
        ],
      },
    );
    expect(await findings('OL-25', distinct)).toEqual([]);
  });
  it('OL-18 only flags a Top N heading with nothing planned', async () => {
    const planned = brief({}, section({ heading: 'Top 5 loại màng PE' }));
    expect(await findings('OL-18', planned)).toEqual([]);
    const bare = brief(
      {},
      section({
        heading: 'Top 5 loại màng PE',
        mustCover: [],
        needsData: [],
      }),
    );
    expect((await findings('OL-18', bare)).length).toBe(1);
  });
  it('G-01 checks commitments against the facts, not sources', async () => {
    const flagged = await findings(
      'G-01',
      brief({}, { meta: 'Cam kết giao hàng' }),
    );
    expect(flagged.every((f) => f.level === 'H')).toBe(true);
    const ok = await findings('G-01', {
      ...brief({}, { meta: 'Cam kết giao hàng' }),
      facts: 'Hupuna cam kết giao hàng trong 24 giờ.',
    });
    expect(ok).toEqual([]);
  });
  it('G-07 blocks at H when a user-edited heading is lost', async () => {
    const r = await runRules(
      briefRules.filter((x) => x.id === 'G-07'),
      brief({ lockedHeadings: ['Bảng giá'] }),
      cfg,
    );
    expect(r.passed).toBe(false);
    expect(r.findings[0]?.level).toBe('H');
  });
});

describe('step rules', () => {
  it('OL-20 only warns', async () => {
    const used = brief({
      usedFocusKeywords: [{ keyword: 'Màng PE', url: '/cu' }],
    });
    const r = await runRules(briefRules, used, cfg);
    expect(r.passed).toBe(true);
    expect(r.findings).toEqual([
      expect.objectContaining({ ruleId: 'OL-20', level: 'W' }),
    ]);
  });
  it('OL-16 only warns: the length the user chose wins over competitors', async () => {
    const r = await runRules(
      briefRules.filter((x) => x.id === 'OL-16'),
      brief({ competitorWordCounts: [2000] }),
      cfg,
    );
    expect(r.findings).toEqual([
      expect.objectContaining({ ruleId: 'OL-16', level: 'W' }),
    ]);
  });
  it('missing competitor data no longer blocks or warns on OL-07', async () => {
    const input = brief({ requiredIdeas: [], competitorWordCounts: [] });
    const r = await runRules(briefRules, input, cfg);
    expect(r.passed).toBe(true);
    expect(r.findings).toEqual([]);
  });
  it('runs the title rules inside the outline step', async () => {
    const r = await runRules(outlineStepRules, brief(), cfg);
    expect(r.findings.map((f) => f.ruleId)).toContain('OL-01');
    expect(r.findings.some((f) => f.message.startsWith('CHECK_ERROR'))).toBe(
      false,
    );
  });
});

describe('edit rules still guard the untouched part', () => {
  const before = {
    title: 't',
    meta: '',
    slug: 's',
    focusKeyword: 'màng PE',
    secondary: {},
    intro: '',
    sections: [
      { heading: 'Thông số', level: 2 as const, text: 'Màng dày 17 µm.' },
    ],
  };
  it.each(<[string, EditCheckInput, boolean][]>[
    ['WR-19', { before, after: before, changes: [] }, false],
    [
      'WR-19',
      {
        before,
        after: {
          ...before,
          sections: [{ ...before.sections[0], text: 'Dày 99 µm.' }],
        },
        changes: ['x'],
      },
      true,
    ],
  ])('%s case %# → findings=%s', async (id, i, expected) => {
    const r = await runRules(
      editRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.findings.length > 0]).toEqual([id, expected]);
  });
});

describe('OL-27 sections follow the chosen intents', () => {
  type Intent = OutlineCheckInput['brief']['intent'];
  const run27 = async (
    intents: Intent[],
    sectionIntents: (Intent | undefined)[],
    intentLayout: 'blocks' | 'mixed' = 'blocks',
  ) =>
    (
      await runRules(
        briefRules.filter((r) => r.id === 'OL-27'),
        brief(
          { intent: intents[0], intents, intentLayout },
          {
            sections: sectionIntents.map((intent, i) => ({
              ...outline.sections[0],
              heading: `Mục ${i + 1}`,
              ...(intent ? { intent } : {}),
            })),
          },
        ),
        cfg,
      )
    ).findings;

  it('says nothing for a one-intent article', async () => {
    expect(await run27(['commercial'], [undefined, undefined])).toEqual([]);
  });

  it('flags a block split in two in the blocks layout', async () => {
    const r = await run27(
      ['commercial', 'transactional'],
      ['commercial', 'transactional', 'commercial'],
    );
    expect(r.map((f) => [f.ruleId, f.level])).toEqual([['OL-27', 'W']]);
    expect(r[0].message).toContain('commercial');
    expect(r[0].quote).toBe('Mục 3');
  });

  it('accepts contiguous blocks, a missing section intent counting as the main one', async () => {
    expect(
      await run27(
        ['commercial', 'transactional'],
        [undefined, 'commercial', 'transactional'],
      ),
    ).toEqual([]);
  });

  it('flags a chosen intent no section carries, in both layouts', async () => {
    for (const layout of ['blocks', 'mixed'] as const) {
      const r = await run27(
        ['commercial', 'transactional'],
        ['commercial', 'commercial'],
        layout,
      );
      expect(r.some((f) => f.message.includes('transactional'))).toBe(true);
    }
  });

  it('flags a section intent the article did not choose', async () => {
    const r = await run27(
      ['commercial', 'transactional'],
      ['commercial', 'informational', 'transactional'],
    );
    expect(r.some((f) => f.quote === 'Mục 2')).toBe(true);
  });

  it('wants the main intent first in the blocks layout', async () => {
    const r = await run27(
      ['commercial', 'transactional'],
      ['transactional', 'commercial'],
    );
    expect(r.map((f) => f.quote)).toEqual(['Mục 1']);
    expect(r[0].message).toContain('ý định chính');
  });

  it('lets an H3 without intent follow its H2', async () => {
    const r = await runRules(
      briefRules.filter((x) => x.id === 'OL-27'),
      brief(
        { intent: 'commercial', intents: ['commercial', 'transactional'] },
        {
          sections: [
            { ...outline.sections[0], heading: 'A', intent: 'commercial' },
            { ...outline.sections[0], heading: 'B', intent: 'transactional' },
            { ...outline.sections[0], heading: 'B1', level: 3 },
          ],
        },
      ),
      cfg,
    );
    expect(r.findings).toEqual([]);
  });

  it('lets the mixed layout interleave intents', async () => {
    expect(
      await run27(
        ['commercial', 'transactional'],
        ['commercial', 'transactional', 'commercial'],
        'mixed',
      ),
    ).toEqual([]);
  });
});

import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { Outline } from '../outline/outline.type';
import type { ArticleDraft } from './article.type';
import { type ArticleCheckInput, structureRules } from './structure.rules';

const cfg = loadRuleConfig();
const body = (n: number) => Array.from({ length: n }, () => 'chữ').join(' ');

function input(
  over: {
    text?: string;
    heading?: string;
    level?: 2 | 3;
    source?: string;
    competitor?: string;
    extra?: boolean;
    target?: number;
  } = {},
): ArticleCheckInput {
  const outline: Outline = {
    titles: ['a', 'b', 'c'],
    meta: '',
    slug: 'a',
    focusKeyword: 'màng PE',
    faq: [],
    sections: [
      {
        heading: 'Thông số',
        level: 2,
        goal: 'g',
        secondary: [],
        sourceIds: ['c1'],
        targetWords: over.target ?? 6,
      },
    ],
  };
  const draft: ArticleDraft = {
    title: 'a',
    meta: '',
    slug: 'a',
    focusKeyword: 'màng PE',
    secondary: {},
    intro: '',
    sections: [
      {
        heading: over.heading ?? 'Thông số',
        level: over.level ?? 2,
        text: over.text ?? 'Màng dày 0,5 mm rất dai.',
        sourceIds: ['c1'],
      },
      ...(over.extra
        ? [{ heading: 'Thêm', level: 2 as const, text: 'x', sourceIds: [] }]
        : []),
    ],
  };
  return {
    draft,
    outline,
    sources: [{ id: 'c1', text: over.source ?? 'Độ dày: 0.5mm' }],
    competitorTexts: [over.competitor ?? 'Đối thủ viết về chuyện khác hẳn.'],
  };
}
const pass = async (id: string, i: ArticleCheckInput) =>
  (
    await runRules(
      structureRules.filter((r) => r.id === id),
      i,
      cfg,
    )
  ).passed;

const cases: [string, ArticleCheckInput, boolean][] = [
  ['WR-01', input(), true],
  ['WR-01', input({ extra: true }), false],
  ['WR-02', input({ text: 'Dày 0,5 mm.' }), true],
  ['WR-02', input({ text: 'Dày 0,6 mm.' }), false],
  ['WR-03', input({ text: body(6) }), true],
  ['WR-03', input({ text: body(20) }), false],
  ['WR-18', input(), true],
  [
    'WR-18',
    input({
      text: 'Màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa nhé.',
      competitor:
        'Họ nói màng quấn pallet giúp giữ hàng chắc chắn khi vận chuyển xa.',
    }),
    false,
  ],
  ['WR-24', input(), true],
  ['WR-24', input({ text: 'Giá: [CẦN BỔ SUNG: giá].' }), false],
  ['WR-32', input(), true],
  ['WR-32', input({ text: 'Thông số. Màng dày 0,5 mm.' }), false],
];

describe('structure rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, i, ok) =>
    expect([id, await pass(id, i)]).toEqual([id, ok]),
  );
  it('every structure rule has one passing and one failing case', () => {
    for (const r of structureRules)
      expect([
        r.id,
        cases
          .filter((c) => c[0] === r.id)
          .map((c) => c[2])
          .sort(),
      ]).toEqual([r.id, [false, true]]);
  });
  it('WR-01 rejects a renamed heading', async () =>
    expect(await pass('WR-01', input({ heading: 'Thông số kỹ thuật' }))).toBe(
      false,
    ));
  it('WR-01 rejects a changed level', async () =>
    expect(await pass('WR-01', input({ level: 3 }))).toBe(false));
  it('WR-02 accepts micron spelled differently', async () =>
    expect(
      await pass(
        'WR-02',
        input({ text: 'Dày 17 micron.', source: 'Độ dày 17 µm' }),
      ),
    ).toBe(true));
});

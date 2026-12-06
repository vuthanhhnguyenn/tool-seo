import type { ArticleDraft } from './article/article.type';
import { sourceRules } from './article/source.rules';
import {
  type ArticleCheckInput,
  structureRules,
} from './article/structure.rules';
import { styleRules } from './article/style.rules';
import { loadRuleConfig } from './config/rule-config';
import { type EditCheckInput, editRules } from './edit/edit.rules';
import { runRules } from './engine/runner';
import type { Rule } from './engine/types';
import { briefRules } from './outline/brief.rules';
import type {
  Outline,
  OutlineCheckInput,
  SourceRecord,
} from './outline/outline.type';
import { outlineStepRules } from './rule-sets';

const cfg = { ...loadRuleConfig(), competitors: ['Bao Bì ABC'] };

const FACT = 'Màng dày 17 µm hợp thùng dưới 20 kg.';
const outline: Outline = {
  titles: ['Màng PE là gì', 'Chọn màng PE', 'Thông số màng PE'],
  meta: 'Thông số màng PE',
  slug: 'mang-pe',
  focusKeyword: 'màng PE',
  faq: ['Màng PE là gì?', 'Màng PE dày bao nhiêu?', 'Màng PE dùng thế nào?'],
  sections: [
    {
      heading: 'Thông số',
      level: 2,
      goal: 'g',
      secondary: ['màng quấn'],
      sourceIds: ['c1'],
      targetWords: 500,
      covers: ['i1'],
      differentiator: true,
    },
  ],
};
const sources: SourceRecord[] = [
  { id: 'c1', text: 'Độ dày 17 µm, thùng dưới 20 kg', internal: true },
];
const secret: SourceRecord[] = [
  ...sources,
  { id: 'm', text: 'Giá 52000 một cuộn', confidential: true },
];

const article = (
  text = FACT,
  extra: Partial<ArticleDraft> = {},
): ArticleDraft => ({
  title: 't',
  meta: '',
  slug: 's',
  focusKeyword: 'màng PE',
  secondary: {},
  intro: '',
  sections: [{ heading: 'Thông số', level: 2, text, sourceIds: ['c1'] }],
  claims: [{ sentence: FACT, sourceId: 'c1' }],
  ...extra,
});
const src = (
  text?: string,
  extra: Partial<ArticleDraft> = {},
  s: SourceRecord[] = sources,
): ArticleCheckInput => ({
  draft: article(text, extra),
  outline,
  sources: s,
  competitorTexts: [],
});
const brief = (
  b: Partial<OutlineCheckInput['brief']> = {},
  o: Partial<Outline> = {},
): OutlineCheckInput => ({
  outline: { ...outline, ...o },
  sources,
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
    ...b,
  },
});
const section = (x: object): Partial<Outline> => ({
  sections: [{ ...outline.sections[0], ...x }],
});

type Case<I> = [string, I, boolean];

const sourceCases: Case<ArticleCheckInput>[] = [
  ['G-01', src(), true],
  ['G-01', src('Hupuna bảo hành cuộn màng.'), false],
  ['WR-29', src(), true],
  ['WR-29', src('Màng này không độc hại.'), false],
  ['WR-21', src(), true],
  ['WR-21', src('Nhiều khách hàng đã đổi sang loại này.'), false],
  ['WR-26', src(), true],
  ['WR-26', src('Một cuộn thường khoảng vài trăm mét.'), false],
  ['G-02', src(), true],
  ['G-02', src(FACT, { claims: [{ sentence: FACT, sourceId: 'zz' }] }), false],
  ['G-10', src(FACT, {}, secret), true],
  ['G-10', src('Một cuộn là 52000 đồng.', {}, secret), false],
  ['WR-20', src(), true],
  ['WR-20', src('Dày 99 µm.'), false],
  ['WR-22', src(), true],
  ['WR-22', src(FACT, { claims: [] }), false],
  ['WR-15', src(), true],
  ['WR-15', src('Màng dùng để quấn thùng.'), false],
  ['WR-37', src(), true],
  ['WR-37', src('Màng chất lượng cao.'), false],
];
const styleCases: Case<ArticleDraft>[] = [
  ['WR-07', article('- a\n- b\n- c'), true],
  ['WR-07', article('- a\n- b'), false],
  ['WR-12', article(), true],
  ['WR-12', article('Bạn đang tìm màng quấn?'), false],
  ['WR-28', article(), true],
  ['WR-28', article('Bền hơn hàng trôi nổi.'), false],
  ['WR-44', article(), true],
  ['WR-44', article('Đó chính là điểm khác.'), false],
  ['G-10', article(), true],
  ['G-10', article('Giá nhập của cuộn này thấp.'), false],
  ['G-11', article(), true],
  ['G-11', article('Mang nay dung de quan thung hang.'), false],
  ['G-19', article('Màng quấn thùng (packaging).'), true],
  ['G-19', article('Màng dùng cho packaging.'), false],
];
const briefCases: Case<OutlineCheckInput>[] = [
  ['OL-02', brief(), true],
  ['OL-02', brief({}, { titles: ['Màng PE tốt nhất 2026', 'b', 'c'] }), false],
  ['OL-07', brief(), true],
  ['OL-07', brief({ requiredIdeas: [{ id: 'i9', text: 'bảo quản' }] }), false],
  ['OL-08', brief(), true],
  ['OL-08', brief({}, section({ differentiator: false })), false],
  ['OL-10', brief(), true],
  ['OL-10', brief({}, { faq: ['Câu tự nghĩ?', ...outline.faq] }), false],
  ['OL-11', brief(), true],
  ['OL-11', brief({}, section({ heading: 'Kết luận' })), false],
  ['OL-16', brief(), true],
  ['OL-16', brief({ competitorWordCounts: [2000] }), true],
  ['OL-18', brief(), true],
  ['OL-18', brief({}, section({ heading: 'Bí quyết chọn màng' })), false],
  ['OL-20', brief(), true],
  ['G-01', brief(), true],
  ['G-01', brief({}, { meta: 'Cam kết giao hàng' }), false],
  ['G-02', brief(), true],
  ['G-02', brief({}, section({ sourceIds: ['zz'] })), false],
  ['G-07', brief({ lockedHeadings: ['Thông số'] }), true],
  ['G-07', brief({ lockedHeadings: ['Bảng giá'] }), false],
  ['G-09', brief(), true],
  ['G-09', brief({}, { meta: 'Hơn Bao Bì ABC' }), false],
  ['G-14', brief(), true],
  ['G-14', brief({ secondaryKeywords: [] }), false],
];
const before = article();
const editCases: Case<EditCheckInput>[] = [
  ['WR-19', { before, after: before, changes: [] }, true],
  ['WR-19', { before, after: article('Dày 99 µm.'), changes: ['x'] }, false],
];

function suite<I>(name: string, rules: Rule<I>[], cases: Case<I>[]) {
  describe(name, () => {
    it.each(cases)('%s case %# → passes=%s', async (id, input, ok) => {
      const r = await runRules(
        rules.filter((x) => x.id === id),
        input,
        cfg,
      );
      expect([id, r.passed]).toEqual([id, ok]);
    });
    it('has a case for every rule', () => {
      for (const r of rules) expect(cases.map((c) => c[0])).toContain(r.id);
    });
  });
}
suite('source rules', sourceRules, sourceCases);
suite('style rules', styleRules, styleCases);
suite('brief rules', briefRules, briefCases);
suite('edit rules', editRules, editCases);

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
  it('missing competitor data warns instead of blocking', async () => {
    const input = brief({ requiredIdeas: [], competitorWordCounts: [] });
    const r = await runRules(briefRules, input, cfg);
    expect(r.passed).toBe(true);
    expect(r.findings.map((f) => f.ruleId)).toEqual(['OL-07', 'OL-16']);
  });
  it('checks intro numbers too (WR-02)', async () => {
    const r = await runRules(
      structureRules.filter((x) => x.id === 'WR-02'),
      src(FACT, { intro: 'Dày 99 µm.' }),
      cfg,
    );
    expect(r.passed).toBe(false);
  });
  it('runs the title rules inside the outline step', async () => {
    const r = await runRules(outlineStepRules, brief(), cfg);
    expect(r.findings.map((f) => f.ruleId)).toContain('OL-01');
    expect(r.findings.some((f) => f.message.startsWith('CHECK_ERROR'))).toBe(
      false,
    );
  });
});

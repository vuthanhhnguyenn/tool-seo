import { BadRequestException } from '@nestjs/common';
import { RulesController } from './rules.controller';
import { setRuleRuntimeHooks } from './management/rule-runtime';

it('returns the active writing rules and uses the same version for checks', async () => {
  const original = controller.writingConfig('article');
  setRuleRuntimeHooks({
    getRuleOverride: (id) => id === 'WR-68' ? { enabled: false, level: 'W' } : undefined,
    getPhraseOverrides: () => ({}),
    recordExecution: () => {},
  });
  try {
    const config = controller.writingConfig('article');
    expect(config.ruleSetVersion).not.toBe(original.ruleSetVersion);
    expect(config.rules).toContainEqual({ id: 'WR-68', level: 'W', enabled: false });
    const checked = await controller.check({ draft: draft('Một câu ngắn.') });
    expect(checked.ruleSetVersion).toBe(config.ruleSetVersion);
  } finally {
    setRuleRuntimeHooks(null);
  }
});

const judged: string[][] = [];
const controller = new RulesController({
  judge: async (ids: string[]) => {
    judged.push(ids);
    return [];
  },
} as never);
const draft = (text: string) => ({
  focusKeyword: 'màng PE',
  intro: '',
  sections: [{ heading: 'Thông số', level: 2, text, sourceIds: [] }],
});
const outline = (heading = 'Thông số') => ({
  titles: [
    'Màng PE là gì? Công dụng, phân loại và cách chọn mua',
    'Màng PE là gì và nên chọn loại nào cho kho hàng nhỏ',
    'Màng PE quấn hàng: thông số, loại phổ biến, cách chọn',
  ],
  meta: 'Màng PE là màng nhựa mỏng dùng quấn và bọc hàng. Bài nêu thông số thật, các loại phổ biến và cách chọn đúng khổ, đúng độ dày cho kho.',
  slug: 'mang-pe',
  focusKeyword: 'màng PE',
  faq: [],
  sections: [
    {
      heading,
      level: 2,
      angle: 'Mục này nêu thông số.',
      mustCover: ['độ dày'],
      secondary: [],
      terms: [],
      needsData: [],
      targetWords: 300,
    },
  ],
});
const brief = () => ({
  intent: 'informational',
  pageType: 'blog',
});

describe('RulesController.check', () => {
  it('reports a banned phrase as advice, not a block', async () => {
    const r = await controller.check({
      draft: draft('Hãy cùng tìm hiểu màng PE.'),
    });
    expect(r.passed).toBe(true);
    const wr08 = r.findings.find((f) => f.ruleId === 'WR-08');
    expect(wr08?.level).toBe('W');
  });

  it('rejects a request without draft with 400', async () => {
    await expect(controller.check({})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('still checks the facts rules without an outline', async () => {
    const r = await controller.check({ draft: draft('Giá 25.000đ một cuộn.') });
    expect(r.passed).toBe(false);
    expect(r.findings.map((f) => f.ruleId)).toContain('WR-60');
    expect(r.findings.map((f) => f.ruleId)).not.toContain('WR-01');
  });

  it('checks the outline rules only when an outline is given', async () => {
    const r = await controller.check({
      draft: draft('Màng PE quấn tay, dày 17 µm.'),
      outline: outline('Khác hẳn'),
    });
    expect(r.passed).toBe(false);
    expect(r.findings.map((f) => f.ruleId)).toContain('WR-01');
  });

  it('calls the judge only when asked and no code rule blocks', async () => {
    judged.length = 0;
    await controller.check({ draft: draft('Màng PE quấn tay.') });
    expect(judged).toHaveLength(0);
    await controller.check({
      draft: draft('Màng PE quấn tay.'),
      useJudge: true,
    });
    expect(judged).toHaveLength(1);
    judged.length = 0;
    await controller.check({
      draft: draft('Giá 25.000đ một cuộn.'),
      useJudge: true,
    });
    expect(judged).toHaveLength(0);
    await controller.check({
      draft: draft('Giá 25.000đ một cuộn.'),
      useJudge: true,
      forceJudge: true,
    });
    expect(judged).toHaveLength(1);
  });

  it('says whether the judge read the draft', async () => {
    judged.length = 0;
    const blocked = await controller.check({
      draft: draft('Giá 25.000đ một cuộn.'),
      useJudge: true,
    });
    expect(blocked.judged).toBe(false);
    expect(judged).toHaveLength(0);
    const clean = await controller.check({
      draft: draft('Màng PE quấn tay.'),
      useJudge: true,
    });
    expect(clean.judged).toBe(true);
    expect(judged).toHaveLength(1);
  });

  it('does not count a judge that failed as having read the draft', async () => {
    const failing = new RulesController({
      judge: async () => [
        { ruleId: 'WR-42', level: 'W', message: 'CHECK_ERROR: x' },
      ],
    } as never);
    const r = await failing.check({
      draft: draft('Màng PE quấn tay.'),
      useJudge: true,
      forceJudge: true,
    });
    expect(r.judged).toBe(false);
  });
});

describe('RulesController.checkOutline', () => {
  it('checks with code rules only, never the judge', async () => {
    judged.length = 0;
    const r = await controller.checkOutline({
      outline: outline(),
      brief: brief(),
      useJudge: true,
    });
    expect(judged).toHaveLength(0);
    expect(r.passed).toBe(true);
    expect(r.findings.some((f) => f.message.startsWith('CHECK_ERROR'))).toBe(
      false,
    );
  });

  it('reports title suggestions without blocking the outline', async () => {
    const r = await controller.checkOutline({
      outline: { ...outline(), titles: ['Chọn màng PE', 'b', 'c'] },
      brief: brief(),
    });
    expect(r.passed).toBe(true);
    expect(
      r.findings.some((f) => f.ruleId === 'OL-01' && f.level === 'W'),
    ).toBe(true);
  });

  it('keeps the intent of each section for the rules', async () => {
    const o = outline();
    const r = await controller.checkOutline({
      outline: {
        ...o,
        sections: [
          { ...o.sections[0], heading: 'A', intent: 'commercial' },
          { ...o.sections[0], heading: 'B', intent: 'commercial' },
        ],
      },
      brief: {
        ...brief(),
        intent: 'commercial',
        intents: ['commercial', 'transactional'],
      },
    });
    // the transactional block is missing: only visible if section intents reached the rule
    expect(
      r.findings.some(
        (f) => f.ruleId === 'OL-27' && f.message.includes('transactional'),
      ),
    ).toBe(true);
    expect(
      r.findings.some((f) => f.ruleId === 'OL-27' && f.quote === 'A'),
    ).toBe(false);
  });

  it('accepts an outline saved before v2, reading angle from goal', async () => {
    const old = outline() as Record<string, unknown>;
    const sections = old.sections as Record<string, unknown>[];
    sections[0] = {
      heading: 'Thông số',
      level: 2,
      goal: 'Mục này nêu thông số.',
      mustCover: ['độ dày', 'khổ rộng'],
      secondary: [],
      sourceIds: ['c1'],
      targetWords: 300,
    };
    const r = await controller.checkOutline({
      outline: old,
      brief: brief(),
    });
    expect(r.findings.some((f) => f.message.startsWith('CHECK_ERROR'))).toBe(
      false,
    );
    // angle came from goal, so OL-14 has nothing to flag
    expect(r.findings.some((f) => f.ruleId === 'OL-14')).toBe(false);
  });
});

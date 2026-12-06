import { BadRequestException } from '@nestjs/common';
import { RulesController } from './rules.controller';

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

describe('RulesController', () => {
  it('reports a WR-08 finding for a banned phrase', async () => {
    const r = await controller.check({
      draft: draft('Hãy cùng tìm hiểu màng PE.'),
    });
    expect(r.passed).toBe(false);
    expect(r.findings.map((f) => f.ruleId)).toContain('WR-08');
  });
  it('rejects a request without draft with 400', async () => {
    await expect(controller.check({})).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
  it('runs structure rules only when an outline is given', async () => {
    const r = await controller.check({ draft: draft('Dày 9 mm.') });
    expect(r.findings.some((f) => f.ruleId === 'WR-02')).toBe(false);
  });
  it('calls the judge only when useJudge is true and code checks pass', async () => {
    judged.length = 0;
    await controller.check({
      draft: draft('Hãy cùng tìm hiểu.'),
      useJudge: true,
    });
    expect(judged).toHaveLength(0);
  });
  it('says whether the judge read the draft, and can be made to', async () => {
    judged.length = 0;
    const body = { draft: draft('Hãy cùng tìm hiểu.'), useJudge: true };
    expect((await controller.check(body)).judged).toBe(false);
    const forced = await controller.check({ ...body, forceJudge: true });
    expect(forced.judged).toBe(true);
    expect(judged).toHaveLength(1);
  });
  it('does not count a judge that failed as having read the draft', async () => {
    const failing = new RulesController({
      judge: async () => [
        { ruleId: 'WR-21', level: 'H', message: 'CHECK_ERROR: x' },
      ],
    } as never);
    const r = await failing.check({
      draft: draft('Dày 9 mm.'),
      useJudge: true,
      forceJudge: true,
    });
    expect(r.judged).toBe(false);
  });
});

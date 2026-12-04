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
});

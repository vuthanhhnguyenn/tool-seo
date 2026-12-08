import { judge, JUDGE_RULES } from './judge';

const TEXT =
  'Màng PE quấn tay dày 17 µm. Nhìn chung, đây là giải pháp đóng gói rất đáng tiền.';
type Call = {
  tier: string;
  temperature: number;
  promptFile: string;
  ruleSetVersion?: string;
  vars: Record<string, string>;
};
const fakeAi = (result: unknown) => {
  const calls: Call[] = [];
  return {
    calls,
    call: <T>(o: Call): Promise<T> => {
      calls.push(o);
      return result instanceof Error
        ? Promise.reject(result)
        : Promise.resolve(result as T);
    },
  };
};

describe('judge', () => {
  it('keeps a finding whose quote is in the text, with the spec level', async () => {
    const ai = fakeAi({
      findings: [
        {
          ruleId: 'WR-42',
          quote: 'đây là giải pháp đóng gói rất đáng tiền',
          message: 'rút bài học',
          violates: true,
        },
      ],
    });
    const f = await judge(ai, ['WR-42'], TEXT, [], 'v1');
    expect(f).toEqual([
      {
        ruleId: 'WR-42',
        level: 'W',
        quote: 'đây là giải pháp đóng gói rất đáng tiền',
        message: 'rút bài học',
      },
    ]);
  });
  it('asks the judge tier, which is a stronger model than lite', async () => {
    const ai = fakeAi({ findings: [] });
    await judge(ai, ['WR-42'], TEXT, [], 'v1');
    expect(ai.calls[0].tier).toBe('judge');
  });
  it('drops a finding the judge itself concluded is not a violation', async () => {
    const ai = fakeAi({
      findings: [
        {
          ruleId: 'WR-42',
          quote: 'Màng PE quấn tay',
          message: 'nêu dữ kiện, không vi phạm',
          violates: false,
        },
      ],
    });
    expect(await judge(ai, ['WR-42'], TEXT, [], 'v1')).toEqual([]);
  });
  it('drops a finding whose quote is not in the text', async () => {
    const ai = fakeAi({
      findings: [{ ruleId: 'WR-42', quote: 'câu không hề có', message: 'x' }],
    });
    expect(await judge(ai, ['WR-42'], TEXT, [], 'v1')).toEqual([]);
  });
  it('cuts a long quote to its first 20 words instead of losing the finding', async () => {
    const words = Array.from({ length: 25 }, (_, i) => `màng${i}`);
    const long = words.join(' ');
    const ai = fakeAi({
      findings: [
        { ruleId: 'WR-42', quote: long, message: 'x', violates: true },
      ],
    });
    const f = await judge(ai, ['WR-42'], `Mở. ${long}.`, [], 'v1');
    expect(f.map((x) => x.quote)).toEqual([words.slice(0, 20).join(' ')]);
  });
  it('drops a finding for a rule that was not asked', async () => {
    const ai = fakeAi({
      findings: [{ ruleId: 'WR-43', quote: 'Màng PE quấn tay', message: 'x' }],
    });
    expect(await judge(ai, ['WR-42'], TEXT, [], 'v1')).toEqual([]);
  });
  it('turns a judge failure into a non-blocking CHECK_ERROR for every asked rule', async () => {
    const f = await judge(
      fakeAi(new Error('hết lượt')),
      ['WR-42', 'WR-43'],
      TEXT,
      [],
      'v1',
    );
    expect(
      f.map((x) => [x.ruleId, x.level, x.message.startsWith('CHECK_ERROR')]),
    ).toEqual([
      ['WR-42', 'W', true],
      ['WR-43', 'W', true],
    ]);
  });
  it('rejects an unknown rule id up front', async () => {
    await expect(
      judge(fakeAi({ findings: [] }), ['XX-99'], TEXT, [], 'v1'),
    ).rejects.toThrow(/XX-99/);
  });
  it('calls the judge tier at temperature 0 with rules, text and sources as data', async () => {
    const ai = fakeAi({ findings: [] });
    await judge(ai, ['WR-42'], TEXT, [{ id: 'c1', text: 'dày 17 µm' }], 'v1');
    expect(ai.calls[0]).toMatchObject({
      tier: 'judge',
      temperature: 0,
      promptFile: 'judge.md',
      ruleSetVersion: 'v1',
    });
    expect(Object.keys(ai.calls[0].vars).sort()).toEqual([
      'bai_viet',
      'luat',
      'nguon',
    ]);
    expect(ai.calls[0].vars.luat).toContain('WR-42');
  });

  it('defines every remaining judge rule, all advice-only (spec §7)', () => {
    expect(Object.keys(JUDGE_RULES).sort()).toEqual(
      [
        'G-04',
        'G-17',
        'OL-02',
        'OL-05',
        'OL-06',
        'OL-09',
        'OL-11',
        'OL-12',
        'OL-18',
        'OL-22',
        'WR-07',
        'WR-10',
        'WR-11',
        'WR-12',
        'WR-23',
        'WR-28',
        'WR-32',
        'WR-36',
        'WR-38',
        'WR-40',
        'WR-42',
        'WR-43',
        'WR-44',
        'WR-46',
        'WR-47',
      ].sort(),
    );
    for (const r of Object.values(JUDGE_RULES))
      expect([r.text.length > 0, r.level]).toEqual([true, 'W']);
  });

  it('drops the source-based criteria and the voice-sample criterion', () => {
    for (const id of ['WR-15', 'WR-21', 'WR-22', 'WR-26', 'WR-37', 'WR-51'])
      expect([id, JUDGE_RULES[id]]).toEqual([id, undefined]);
  });
});

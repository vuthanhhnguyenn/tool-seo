import { loadRuleConfig } from '../config/rule-config';
import type { Finding, Rule } from './types';
import { runWithFixes } from './fix-loop';

const cfg = loadRuleConfig();
const bannedWord: Rule<string> = {
  id: 'T-01',
  level: 'B',
  enforce: ['C'],
  check: (s) =>
    s.includes('tóm lại')
      ? [{ ruleId: 'T-01', level: 'B', quote: 'tóm lại', message: 'x' }]
      : [],
};
const judgeNone = async () => [] as Finding[];

describe('runWithFixes', () => {
  it('passes without fixing when clean', async () => {
    const r = await runWithFixes({
      input: 'sạch',
      rules: [bannedWord],
      judgeIds: [],
      cfg,
      textOf: (s) => s,
      fix: async (s) => s,
      judgeFn: judgeNone,
    });
    expect([r.report.passed, r.rounds]).toEqual([true, 0]);
  });
  it('passes after one successful fix', async () => {
    const r = await runWithFixes({
      input: 'tóm lại',
      rules: [bannedWord],
      judgeIds: [],
      cfg,
      textOf: (s) => s,
      fix: async () => 'sạch',
      judgeFn: judgeNone,
    });
    expect([r.report.passed, r.rounds, r.output]).toEqual([true, 1, 'sạch']);
  });
  it('stops after 2 fixes and reports failure', async () => {
    let fixes = 0;
    const r = await runWithFixes({
      input: 'tóm lại',
      rules: [bannedWord],
      judgeIds: [],
      cfg,
      textOf: (s) => s,
      fix: async (s) => {
        fixes++;
        return s;
      },
      judgeFn: judgeNone,
    });
    expect([r.report.passed, fixes]).toEqual([false, 2]);
  });
  it('does not call judge when code checks fail', async () => {
    let judged = 0;
    await runWithFixes({
      input: 'tóm lại',
      rules: [bannedWord],
      judgeIds: ['WR-42'],
      cfg,
      textOf: (s) => s,
      fix: async (s) => s,
      judgeFn: async () => {
        judged++;
        return [];
      },
    });
    expect(judged).toBe(0);
  });
  it('fails on judge findings and passes them to fix', async () => {
    const seen: Finding[][] = [];
    const r = await runWithFixes({
      input: 'a',
      rules: [],
      judgeIds: ['WR-42'],
      cfg,
      textOf: (s) => s,
      fix: async (_s, f) => {
        seen.push(f);
        return 'b';
      },
      judgeFn: async (_ids, text) =>
        text === 'a'
          ? [{ ruleId: 'WR-42', level: 'B', quote: 'a', message: 'x' }]
          : [],
    });
    expect([r.report.passed, seen[0][0].ruleId]).toEqual([true, 'WR-42']);
  });
  it('rejects a fix round that adds findings and keeps the earlier output', async () => {
    const two: Rule<string> = {
      id: 'T-02',
      level: 'B',
      enforce: ['C'],
      check: (s) =>
        [...s.matchAll(/x/g)].map(() => ({
          ruleId: 'T-02',
          level: 'B' as const,
          message: 'x',
        })),
    };
    const r = await runWithFixes({
      input: 'x',
      rules: [two],
      judgeIds: [],
      cfg,
      textOf: (s) => s,
      fix: async (s) => s + 'xx',
      judgeFn: judgeNone,
    });
    expect([r.output, r.report.passed]).toEqual(['x', false]);
  });
});

describe('WR-52', () => {
  const mark = (id: string, ch: string): Rule<string> => ({
    id,
    level: 'B',
    enforce: ['C'],
    check: (s) =>
      s.includes(ch) ? [{ ruleId: id, level: 'B', message: 'x' }] : [],
  });
  it('rejects a fix that trades two problems for a different one', async () => {
    const r = await runWithFixes({
      input: 'ab',
      rules: [mark('A', 'a'), mark('B', 'b'), mark('C', 'c')],
      judgeIds: [],
      cfg,
      textOf: (s) => s,
      fix: async () => 'c',
      judgeFn: judgeNone,
    });
    expect(r.output).toBe('ab');
  });
  it('keeps a fix that clears code errors even if the first judge run finds some', async () => {
    const r = await runWithFixes({
      input: 'a',
      rules: [mark('A', 'a')],
      judgeIds: ['WR-42'],
      cfg,
      textOf: (s) => s,
      fix: async () => 'ok',
      judgeFn: async () => [
        { ruleId: 'WR-42', level: 'B', message: '1' },
        { ruleId: 'WR-42', level: 'B', message: '2' },
      ],
    });
    expect(r.output).toBe('ok');
  });
});

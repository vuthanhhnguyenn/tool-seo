import type { Finding, Level, Rule } from './types';
import { runRules } from './runner';
import { ruleSetVersion } from './rule-set';
import { loadRuleConfig } from '../config/rule-config';

const cfg = loadRuleConfig();
const f = (ruleId: string, level: Level): Finding => ({
  ruleId,
  level,
  message: 'x',
});
const rule = (
  id: string,
  level: Level,
  check: Rule<unknown>['check'],
): Rule<unknown> => ({ id, level, enforce: ['C'], check });

describe('runRules', () => {
  it('passes when only W findings', async () =>
    expect(
      (await runRules([rule('X', 'W', () => [f('X', 'W')])], {}, cfg)).passed,
    ).toBe(true));
  it('fails on a B finding', async () =>
    expect(
      (await runRules([rule('X', 'B', () => [f('X', 'B')])], {}, cfg)).passed,
    ).toBe(false));
  it('turns a throwing check into CHECK_ERROR and fails', async () => {
    const r = await runRules(
      [
        rule('X', 'B', () => {
          throw new Error('boom');
        }),
      ],
      {},
      cfg,
    );
    expect(r.passed).toBe(false);
    expect(r.findings[0].message).toMatch(/^CHECK_ERROR/);
  });
  it('a W rule that throws still fails the run', async () =>
    expect(
      (
        await runRules(
          [
            rule('X', 'W', () => {
              throw new Error('boom');
            }),
          ],
          {},
          cfg,
        )
      ).passed,
    ).toBe(false));
  it('times out a hanging check', async () => {
    const r = await runRules(
      [rule('X', 'B', () => new Promise(() => {}))],
      {},
      cfg,
      50,
    );
    expect(r.findings[0].message).toMatch(/CHECK_ERROR/);
  });
  it('skips rules without a check', async () =>
    expect(
      (await runRules([{ id: 'P', level: 'B', enforce: ['P'] }], {}, cfg))
        .passed,
    ).toBe(true));
  it('reports the rule set version', async () =>
    expect((await runRules([], {}, cfg)).ruleSetVersion).toMatch(
      /^[0-9a-f]{12}$/,
    ));
});

describe('ruleSetVersion', () => {
  const rs = [rule('A', 'B', () => [])];
  it('changes when config changes', () =>
    expect(ruleSetVersion(rs, cfg)).not.toBe(
      ruleSetVersion(rs, { ...cfg, banned: [...cfg.banned, 'x'] }),
    ));
  it('changes when a level changes', () =>
    expect(ruleSetVersion(rs, cfg)).not.toBe(
      ruleSetVersion([rule('A', 'W', () => [])], cfg),
    ));
});

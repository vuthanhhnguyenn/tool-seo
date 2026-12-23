import { JUDGE_RULES } from '../judge/judge';
import { articleRules } from '../rule-sets';
import { getRuleRegistry } from './rule-registry';

/** Registry entries of the writing side: the article, the outline and the two judge steps. */
const writingEntries = () =>
  getRuleRegistry().filter((e) =>
    ['article', 'outline', 'judge'].includes(e.module),
  );

describe('rule registry (spec §7)', () => {
  it('every writing entry carries a real title, not a fallback', () => {
    for (const e of writingEntries()) {
      expect([
        e.key,
        e.title.startsWith('Quy tắc ') || e.title.startsWith('AI Judge '),
      ]).toEqual([e.key, false]);
    }
  });

  it('every writing entry carries a real description, not a fallback', () => {
    for (const e of writingEntries()) {
      expect([
        e.key,
        e.description.startsWith('Quy tắc kiểm tra tự động') ||
          e.description.startsWith('Quy tắc chấm ngữ nghĩa'),
      ]).toEqual([e.key, false]);
    }
  });

  it('lists every rule that runs on an article, so each can be managed', () => {
    const ids = new Set(writingEntries().map((e) => e.id));
    expect(articleRules.map((r) => r.id).filter((id) => !ids.has(id))).toEqual(
      [],
    );
  });

  it('drops the removed rules', () => {
    const ids = new Set(getRuleRegistry().map((e) => e.id));
    for (const id of [
      'WR-02',
      'WR-13',
      'WR-15',
      'WR-20',
      'WR-22',
      'WR-37',
      'G-02',
      'G-10',
      'OL-21',
      'WR-51',
    ])
      expect([id, ids.has(id)]).toEqual([id, false]);
    // the internal-terms rule lives on as G-20
    expect(ids.has('G-20')).toBe(true);
  });

  it('lists the new rules of the v2 set', () => {
    const ids = new Set(writingEntries().map((e) => e.id));
    for (const id of [
      'WR-60',
      'WR-61',
      'WR-62',
      'WR-63',
      'WR-64',
      'WR-65',
      'WR-66',
      'WR-67',
      'WR-68',
      'OL-23',
      'OL-24',
      'OL-27',
    ])
      expect([id, ids.has(id)]).toEqual([id, true]);
  });

  it('judge entries default to their criterion level, all advice', () => {
    for (const e of getRuleRegistry().filter((x) => x.module === 'judge'))
      expect([e.id, e.defaultLevel, JUDGE_RULES[e.id]?.level]).toEqual([
        e.id,
        'W',
        'W',
      ]);
  });
});

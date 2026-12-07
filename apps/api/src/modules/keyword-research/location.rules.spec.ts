import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import {
  type LocationInput,
  type LocationVerdict,
  locationRules,
} from './rules/location.rules';

const cfg = loadRuleConfig();

const verdict = (extra: Partial<LocationVerdict> = {}): LocationVerdict => ({
  id: 1,
  location: 'Hà Nội',
  matchedText: 'Hà Nội',
  reason: 'Từ khóa ghi rõ khu vực Hà Nội',
  ...extra,
});

const input = (
  v: Partial<LocationVerdict>[],
  extra: Partial<LocationInput> = {},
): LocationInput => ({
  inputIds: [1],
  texts: { 1: 'thùng carton tại Hà Nội' },
  verdicts: v as LocationVerdict[],
  ...extra,
});

const cases: [string, LocationInput, boolean][] = [
  ['LO-01', input([verdict()]), true],
  [
    'LO-01',
    input([verdict({ matchedText: 'ha noi' })], {
      texts: { 1: 'Thùng Carton HÀ NỘI' },
    }),
    true,
  ],
  ['LO-01', input([verdict({ matchedText: 'Hải Phòng' })]), false],
  ['LO-01', input([verdict({ matchedText: null })]), false],
  ['LO-01', input([verdict({ location: null, matchedText: 'Hà Nội' })]), false],
  ['LO-01', input([verdict({ location: null, matchedText: null })]), true],
  ['LO-02', input([verdict()]), true],
  ['LO-02', input([]), false],
  ['LO-02', input([verdict(), verdict()]), false],
  ['LO-02', input([verdict(), verdict({ id: 7 })]), false],
  ['LO-03', input([verdict()]), true],
  ['LO-03', input([verdict({ reason: 'vì phù hợp' })]), false],
  [
    'LO-03',
    input([verdict({ reason: 'Một câu. Hai câu. Ba câu.' })]),
    false,
  ],
  [
    'LO-03',
    input([verdict({ location: null, matchedText: null, reason: '' })]),
    true,
  ],
];

describe('location rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, i, ok) => {
    const r = await runRules(
      locationRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.passed]).toEqual([id, ok]);
  });
});

// Real AI drafts with known faults: a rule change must keep catching them (README.md).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleCheckInput } from '../article/structure.rules';
import { articleRules } from '../rule-sets';

const read = <T>(name: string): T =>
  JSON.parse(readFileSync(join(__dirname, `${name}.json`), 'utf8')) as T;
const expected =
  read<Record<string, { catches: Record<string, number>; quiet: string[] }>>(
    'expected',
  );

const LABEL = /^Mục cha:\s*/gmu;

function load(name: string): ArticleCheckInput {
  const saved =
    read<Pick<ArticleCheckInput, 'draft' | 'faq' | 'links' | 'outline'>>(name);
  return {
    ...saved,
    facts: '',
    catalogText: '',
    terms: saved.draft.sections.map(() => []),
    longTail: [],
    competitorTexts: [],
  };
}

async function counts(input: ArticleCheckInput) {
  const { findings } = await runRules(articleRules, input, loadRuleConfig());
  const out: Record<string, number> = {};
  for (const f of findings) out[f.ruleId] = (out[f.ruleId] ?? 0) + 1;
  return out;
}

describe.each(Object.entries(expected))('golden article %s', (name, want) => {
  it('keeps catching its known faults and stays quiet elsewhere', async () => {
    const got = await counts(load(name));
    for (const [id, n] of Object.entries(want.catches))
      expect([id, (got[id] ?? 0) >= n]).toEqual([id, true]);
    for (const id of want.quiet) expect([id, got[id] ?? 0]).toEqual([id, 0]);
  });

  it('stops reporting a leaked label once it is gone', async () => {
    const input = load(name);
    for (const s of input.draft.sections) s.text = s.text.replace(LABEL, '');
    expect((await counts(input))['WR-87']).toBeUndefined();
  });
});

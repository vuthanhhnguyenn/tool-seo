import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';

const list = z
  .array(z.string().min(1))
  .transform((xs) => xs.map((x) => x.normalize('NFC')));

const fileSchema = z.object({
  banned: list,
  openingOnly: list,
  chatbot: list,
  superlatives: list,
  superlativeAllow: list,
  vagueAuthority: list,
  dataOnly: list,
  connectors: list,
  structures: list,
  contrasts: list,
  philosophy: list,
  inflation: list,
  selfReference: list,
  competitors: list,
  commitments: list,
  safetyClaims: list,
  storyClaims: list,
  estimates: list,
  competitorComparisons: list,
  closingLines: list,
  englishWords: list,
  internalTerms: list,
  baitHeadings: list,
  genericEndings: list,
  callToAction: list,
});

export type RuleConfig = z.infer<typeof fileSchema> & {
  voice: { self: 'Hupuna'; reader: 'bạn' };
};

import { getRuntimePhraseOverrides } from '../management/rule-runtime';

export function loadDefaultRuleConfig(
  path = join(__dirname, 'phrases.vi.json'),
): RuleConfig {
  const data = fileSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
  return { ...data, voice: { self: 'Hupuna', reader: 'bạn' } };
}

export function loadRuleConfig(
  path = join(__dirname, 'phrases.vi.json'),
): RuleConfig {
  const base = loadDefaultRuleConfig(path);
  const overrides = getRuntimePhraseOverrides();
  if (Object.keys(overrides).length === 0) return base;
  return { ...base, ...overrides };
}

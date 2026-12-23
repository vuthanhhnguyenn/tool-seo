// The code rule set of each step, in one place.
import type { Rule } from './engine/types';
import { sourceRules } from './article/source.rules';
import {
  type ArticleCheckInput,
  structureRules,
} from './article/structure.rules';
import { onpageRules } from './article/onpage.rules';
import { styleRules } from './article/style.rules';
import { surfaceRules } from './article/surface.rules';
import { voiceRules } from './article/voice.rules';
import { briefRules } from './outline/brief.rules';
import { outlineRules } from './outline/outline.rules';
import type { OutlineCheckInput } from './outline/outline.type';

/** Step 11: every code rule of a written article. */
export const articleRules: Rule<ArticleCheckInput>[] = [
  ...surfaceRules,
  ...styleRules,
  ...structureRules,
  ...sourceRules,
  ...voiceRules,
  ...onpageRules,
];

/** Step 10. */
export const outlineStepRules: Rule<OutlineCheckInput>[] = [
  ...outlineRules.map(({ check, ...r }): Rule<OutlineCheckInput> => ({
    ...r,
    check: check && ((i, cfg) => check(i.outline, cfg)),
  })),
  ...briefRules,
];

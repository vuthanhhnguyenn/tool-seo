// The code rule set of each step, in one place.
import type { ArticleDraft } from './article/article.type';
import { sourceRules } from './article/source.rules';
import {
  type ArticleCheckInput,
  structureRules,
} from './article/structure.rules';
import { styleRules } from './article/style.rules';
import { surfaceRules } from './article/surface.rules';
import type { Rule } from './engine/types';
import { briefRules } from './outline/brief.rules';
import { outlineRules } from './outline/outline.rules';
import type { OutlineCheckInput } from './outline/outline.type';

/** Step 11, needs the article only. */
export const articleTextRules: Rule<ArticleDraft>[] = [
  ...surfaceRules,
  ...styleRules,
];

/** Step 11, needs the approved outline and sources. */
export const articleSourceRules: Rule<ArticleCheckInput>[] = [
  ...structureRules,
  ...sourceRules,
];

/** Step 10. */
export const outlineStepRules: Rule<OutlineCheckInput>[] = [
  ...outlineRules.map(({ check, ...r }): Rule<OutlineCheckInput> => ({
    ...r,
    check: check && ((i, cfg) => check(i.outline, cfg)),
  })),
  ...briefRules,
];

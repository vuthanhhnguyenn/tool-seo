import { parseWrittenArticle, type FindingDto } from '@seo/shared';
import { articleRules } from '../../core/rules/rule-sets';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';

/** The same code rules as the writing pages, without the AI judge. Undefined when the text is not an article. */
export async function checkArticle(
  markdown: string,
  keyword: string,
  facts: string,
  catalogText: string,
): Promise<FindingDto[] | undefined> {
  const article = parseWrittenArticle(markdown);
  if (!article) return undefined;
  const report = await runRules(
    articleRules,
    {
      draft: {
        title: article.title,
        h1: article.h1,
        meta: article.meta,
        slug: article.slug,
        focusKeyword: keyword,
        secondary: {},
        intro: article.intro,
        sections: article.sections,
      },
      facts,
      catalogText,
      terms: [],
      longTail: [],
      competitorTexts: [],
      links: article.links,
      faq: article.faq,
    },
    loadRuleConfig(),
  );
  return report.findings;
}

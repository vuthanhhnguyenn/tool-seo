import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import {
  ArticleCheckRequestSchema,
  OutlineCheckRequestSchema,
  OutlineSchema,
} from '@seo/shared';
import type { z } from 'zod';
import { fullText } from './article/article.type';
import type { ArticleCheckInput } from './article/structure.rules';
import { loadRuleConfig } from './config/rule-config';
import { runRules } from './engine/runner';
import type { Finding, RuleReport } from './engine/types';
import { ARTICLE_JUDGE_IDS, OUTLINE_JUDGE_IDS } from './judge/judge';
import { JudgeService } from './judge/judge.service';
import { outlineText } from './outline/brief.rules';
import type {
  Outline as RulesOutline,
  OutlineCheckInput,
} from './outline/outline.type';
import {
  articleSourceRules,
  articleTextRules,
  outlineStepRules,
} from './rule-sets';

const cfg = loadRuleConfig();
const blocks = (f: Finding) => f.level === 'H' || f.level === 'B';
const report = (ruleSetVersion: string, findings: Finding[]): RuleReport => ({
  ruleSetVersion,
  passed: !findings.some(blocks),
  findings,
});

function parse<S extends z.ZodType>(schema: S, body: unknown): z.infer<S> {
  const parsed = schema.safeParse(body);
  if (!parsed.success)
    throw new BadRequestException(
      parsed.error.issues
        .map((i) => `${i.path.join('.')}: ${i.message}`)
        .join('; '),
    );
  return parsed.data;
}

/** The v2 outline carries its aim in `angle`; until the rules are rewritten they still read `goal`. */
function forRules(outline: z.infer<typeof OutlineSchema>): RulesOutline {
  return {
    titles: outline.titles,
    meta: outline.meta,
    slug: outline.slug,
    focusKeyword: outline.focusKeyword,
    faq: outline.faq,
    sections: outline.sections.map((s) => ({
      heading: s.heading,
      level: s.level,
      goal: s.goal ?? s.angle ?? '',
      secondary: s.secondary,
      sourceIds: s.sourceIds ?? [],
      targetWords: s.targetWords,
      covers: s.covers,
      differentiator: s.differentiator,
    })),
  };
}

/** Try the rule set on a draft or an outline without running any generation step. */
@Controller('rules')
export class RulesController {
  constructor(private readonly judges: JudgeService) {}

  @Post('check')
  async check(@Body() body: unknown): Promise<RuleReport> {
    const req = parse(ArticleCheckRequestSchema, body);
    const text = await runRules(articleTextRules, req.draft, cfg);
    const version = text.ruleSetVersion;
    const findings = [...text.findings];
    if (req.outline) {
      const input: ArticleCheckInput = {
        draft: req.draft,
        outline: forRules(req.outline),
        sources: req.sources,
        competitorTexts: req.competitorTexts,
      };
      const source = await runRules(articleSourceRules, input, cfg);
      findings.push(...source.findings);
    }
    const judging = req.useJudge && (req.forceJudge || !findings.some(blocks));
    if (judging) {
      const article = fullText(req.draft);
      findings.push(
        ...(await this.judges.judge(
          ARTICLE_JUDGE_IDS,
          article,
          req.sources,
          version,
        )),
      );
      // The sample is judged on its own so it can never count as a source of facts.
      if (req.voiceSample)
        findings.push(
          ...(await this.judges.judge(
            ['WR-51'],
            article,
            [{ id: 'bai-mau', text: req.voiceSample }],
            version,
          )),
        );
      else
        findings.push({
          ruleId: 'WR-51',
          level: 'W',
          message: 'Chưa chọn bài mẫu giọng văn',
        });
    }
    const judged =
      judging && !findings.some((f) => f.message.startsWith('CHECK_ERROR'));
    return { ...report(version, findings), judged };
  }

  @Post('check-outline')
  async checkOutline(@Body() body: unknown): Promise<RuleReport> {
    const req = parse(OutlineCheckRequestSchema, body);
    const input: OutlineCheckInput = {
      outline: forRules(req.outline),
      brief: req.brief,
      sources: req.sources,
    };
    const code = await runRules(outlineStepRules, input, cfg);
    const findings = [...code.findings];
    if (req.useJudge && code.passed)
      findings.push(
        ...(await this.judges.judge(
          OUTLINE_JUDGE_IDS,
          outlineText(input),
          req.sources,
          code.ruleSetVersion,
        )),
      );
    return report(code.ruleSetVersion, findings);
  }
}

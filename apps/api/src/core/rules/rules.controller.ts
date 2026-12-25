import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
} from '@nestjs/common';
import {
  ArticleCheckRequestSchema,
  OutlineCheckRequestSchema,
  OutlineSchema,
} from '@seo/shared';
import type { z } from 'zod';
import { fullText } from './article/article.type';
import type { ArticleCheckInput } from './article/structure.rules';
import { attachFindingTargets } from './article/finding-target';
import { loadRuleConfig } from './config/rule-config';
import { effectiveRuleSet, runRules } from './engine/runner';
import type { Finding, RuleReport } from './engine/types';
import { ARTICLE_JUDGE_IDS } from './judge/judge';
import { JudgeService } from './judge/judge.service';
import type {
  Outline as RulesOutline,
  OutlineCheckInput,
} from './outline/outline.type';
import { articleRules, outlineStepRules } from './rule-sets';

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

/**
 * Outlines saved before v2 carry `goal` and `sourceIds`; the shared schema has
 * already copied `goal` into `angle`, so only the legacy fields get dropped.
 */
export function forRules(outline: z.infer<typeof OutlineSchema>): RulesOutline {
  return {
    ...outline,
    sections: outline.sections.map((s) => ({
      heading: s.heading,
      level: s.level,
      angle: s.angle,
      mustCover: s.mustCover,
      secondary: s.secondary,
      terms: s.terms,
      needsData: s.needsData,
      targetWords: s.targetWords,
      covers: s.covers,
      differentiator: s.differentiator,
      intent: s.intent,
    })),
  };
}

/** Try the rule set on a draft or an outline without running any generation step. */
@Controller('rules')
export class RulesController {
  constructor(private readonly judges: JudgeService) {}

  @Get('writing-config')
  writingConfig(@Query('phase') phase: string) {
    if (phase !== 'article' && phase !== 'outline') {
      throw new BadRequestException('phase phải là article hoặc outline');
    }
    const config =
      phase === 'outline'
        ? effectiveRuleSet(outlineStepRules, cfg)
        : effectiveRuleSet(articleRules, cfg);
    return {
      ruleSetVersion: config.version,
      rules: config.entries.map(({ rule, level, enabled }) => ({
        id: rule.id,
        level,
        enabled,
      })),
    };
  }

  @Post('check')
  async check(@Body() body: unknown): Promise<RuleReport> {
    const req = parse(ArticleCheckRequestSchema, body);
    const input: ArticleCheckInput = {
      draft: req.draft,
      ...(req.outline ? { outline: forRules(req.outline) } : {}),
      facts: req.facts,
      catalogText: req.catalogText,
      terms: req.terms,
      longTail: req.longTail,
      competitorTexts: req.competitorTexts,
      readingText: req.readingText,
      links: req.links,
      faq: req.faq,
    };
    const code = await runRules(articleRules, input, cfg);
    const findings = [...code.findings];
    const version = code.ruleSetVersion;
    const judging = req.useJudge && (req.forceJudge || !findings.some(blocks));
    if (judging)
      findings.push(
        ...(await this.judges.judge(
          ARTICLE_JUDGE_IDS,
          fullText(req.draft),
          req.sources,
          version,
        )),
      );
    const judged =
      judging && !findings.some((f) => f.message.startsWith('CHECK_ERROR'));
    const located = attachFindingTargets(findings, req.draft, req.faq);
    return { ...report(version, located), judged };
  }

  @Post('check-outline')
  async checkOutline(@Body() body: unknown): Promise<RuleReport> {
    const req = parse(OutlineCheckRequestSchema, body);
    // Outline checking is code rules only: no judge, no auto-fix (spec §6.3).
    const input: OutlineCheckInput = {
      outline: forRules(req.outline),
      brief: req.brief,
      facts: req.facts,
      catalogText: req.catalogText,
    };
    const code = await runRules(outlineStepRules, input, cfg);
    return report(code.ruleSetVersion, code.findings);
  }
}

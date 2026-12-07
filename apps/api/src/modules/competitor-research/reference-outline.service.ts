import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ReferenceOutlineDtoSchema,
  ReferenceOutlineGroupSchema,
  ReferenceOutlinePayloadSchema,
  effective,
  type ReferenceOutlineDto,
} from '@seo/shared';
import type { Db } from 'mongodb';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { CORE, type AiCallDoc } from '../../core/db/collections';
import { MONGO } from '../../core/db/mongo.module';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runWithFixes } from '../../core/rules/engine/fix-loop';
import { runRules } from '../../core/rules/engine/runner';
import { CompetitorRepo } from './competitor.repo';
import {
  referenceOutlineRules,
  type ReferenceOutlineRuleInput,
} from './rules/outline.rules';
import { competitorPreflightRules } from './rules/preflight.rules';

const PROMPT_FILE = 'competitor-research/reference-outline.md';
const PROMPTS_DIR = resolve(__dirname, '../../../prompts');
const MAX_SHORTLIST = 20;
const ruleCfg = loadRuleConfig();

// Clean schema without JSON Schema `format: "uri"` so strict validators (Groq/OpenRouter) accept it reliably.
const LlmSectionSchema = z.object({
  id: z.string().min(1),
  tag: z.enum(['h2', 'h3']),
  heading: z.string().min(1),
  group: ReferenceOutlineGroupSchema,
  reason: z.string().min(1),
  candidateIds: z.array(z.number().int()),
  evidenceUrls: z.array(z.string()),
});

const LlmOptionSchema = z.object({
  id: z.string().min(1),
  contentType: z.enum(['blog', 'product_page', 'category_page']),
  angle: z.string().min(1),
  targetAudience: z.string().min(1),
  summary: z.string().min(1),
  titleOptions: z.array(z.string().min(1)).min(1).max(5),
  metaDescription: z.string().min(1),
  slug: z.string().min(1),
  suggestedH1: z.string().min(1),
  sections: z.array(LlmSectionSchema),
});

const LlmOutlineSchema = z.object({
  options: z.array(LlmOptionSchema).min(1).max(3),
});

@Injectable()
export class ReferenceOutlineService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
    private readonly catalog: CatalogService,
    @Inject(MONGO) private readonly db: Db,
  ) {}

  async generate(
    runId: number,
    roundId?: number | null,
  ): Promise<ReferenceOutlineDto> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const allCandidates = await this.repo.candidates(runId);
    if (allCandidates.length === 0)
      throw new BadRequestException(
        'Chưa có từ khóa ứng viên để tổng hợp dàn ý tham khảo',
      );

    // Prioritize nen_viet and high-scoring can_nhac; exclude rejected/loai unless nothing else exists
    const nonRejected = allCandidates.filter(
      (c) =>
        effective(c.decision) !== 'rejected' && c.consensus?.label !== 'loai',
    );
    const pool = nonRejected.length > 0 ? nonRejected : allCandidates;
    const shortlist = [...pool]
      .sort((a, b) => {
        const labelRank = (l: string | null | undefined) =>
          l === 'nen_viet' ? 2 : l === 'can_nhac' ? 1 : 0;
        const lr =
          labelRank(b.consensus?.label) - labelRank(a.consensus?.label);
        if (lr !== 0) return lr;
        const scoreDiff =
          (b.consensus?.score ?? -1) - (a.consensus?.score ?? -1);
        if (scoreDiff !== 0) return scoreDiff;
        return b.evidence.length - a.evidence.length;
      })
      .slice(0, MAX_SHORTLIST);

    const pages = await this.repo.pages(runId);
    const crawledPageCount = pages.filter(
      (p) => Boolean(p.fetchedAt) && !p.crawlError,
    ).length;

    const preflight = await runRules(
      competitorPreflightRules,
      {
        productCount: this.catalog.products().length,
        crawledPageCount,
        promptFiles: [PROMPT_FILE],
      },
      ruleCfg,
    );
    if (!preflight.passed) {
      throw new BadRequestException(
        preflight.findings.map((f) => `${f.ruleId}: ${f.message}`).join('; '),
      );
    }

    const allowedCandidateIds = new Set(allCandidates.map((c) => c.id));
    const allowedUrls = new Set<string>([
      ...pages.map((p) => p.url),
      ...(await this.repo.domainKeywords(runId)).map((dk) => dk.url),
      ...allCandidates.flatMap((c) =>
        c.evidence.map((e) => e.url).filter((u): u is string => Boolean(u)),
      ),
    ]);

    const comparisonRow = await this.repo.comparison(runId);
    const topics =
      comparisonRow &&
      Array.isArray((comparisonRow.result as { topics?: unknown }).topics)
        ? (
            comparisonRow.result as {
              topics: {
                topic: string;
                pageCount: number;
                sourceUrls: string[];
              }[];
            }
          ).topics.slice(0, 25)
        : [];

    const company = this.catalog.company();
    const groups = this.catalog.groups().slice(0, 30);
    const products = this.catalog.products().slice(0, 60);
    const catalogContext = JSON.stringify({
      brand: company.brand || 'Hupuna',
      productGroups: groups.map((g) => g.name),
      sampleProducts: products.map((p) => p.name),
    });

    const candidatePayload = shortlist.map((c) => ({
      candidateId: c.id,
      keyword: effective(c.keyword),
      intent: effective(c.intent) ?? c.intentHint,
      contentType: effective(c.contentType),
      label: c.consensus?.label ?? null,
      score: c.consensus?.score ?? null,
      evidenceUrls: [
        ...new Set(
          c.evidence.map((e) => e.url).filter((u): u is string => Boolean(u)),
        ),
      ].slice(0, 3),
    }));

    const promptRaw = readFileSync(resolve(PROMPTS_DIR, PROMPT_FILE), 'utf8');
    const promptVersion = createHash('sha256')
      .update(promptRaw)
      .digest('hex')
      .slice(0, 12);

    const askOutline = async (
      errors: string,
    ): Promise<ReferenceOutlineRuleInput> => {
      const raw = await this.ai.call({
        task: 'competitor_reference_outline',
        tier: 'lite',
        promptFile: PROMPT_FILE,
        vars: {
          seed: run.focusKeyword,
          catalog: catalogContext,
          candidates: JSON.stringify(candidatePayload),
          competitorTopics: JSON.stringify(topics),
          errors: errors || '(không có)',
        },
        schema: LlmOutlineSchema,
        temperature: 0.25,
        maxOutputTokens: 3500,
      });

      const options = raw.options.map((opt, optIdx) => ({
        ...opt,
        id: opt.id || `opt-${optIdx + 1}`,
        titleOptions: [
          ...new Set(opt.titleOptions.map((t) => t.trim()).filter(Boolean)),
        ].slice(0, 5),
        metaDescription: opt.metaDescription.trim(),
        slug: opt.slug.trim().toLowerCase(),
        sections: opt.sections.map((sec, secIdx) => ({
          ...sec,
          id: sec.id || `opt-${optIdx + 1}-sec-${secIdx + 1}`,
          candidateIds: [
            ...new Set(
              sec.candidateIds.filter((id) => allowedCandidateIds.has(id)),
            ),
          ],
          evidenceUrls: [
            ...new Set(sec.evidenceUrls.filter((u) => allowedUrls.has(u))),
          ],
        })),
      }));

      return {
        seedKeyword: run.focusKeyword,
        crawledPageCount,
        allowedCandidateIds,
        allowedUrls,
        options,
      };
    };

    const { output, report, rounds } = await runWithFixes({
      input: await askOutline(''),
      rules: referenceOutlineRules,
      judgeIds: [],
      cfg: ruleCfg,
      textOf: () => '',
      judgeFn: () => Promise.resolve([]),
      fix: (_prev, findings) =>
        askOutline(findings.map((f) => `${f.ruleId}: ${f.message}`).join('\n')),
      maxFixes: 2,
    });

    const sanitizedOptions = output.options;
    const primary = sanitizedOptions[0];
    const allFindings = [...preflight.findings, ...report.findings];
    const sanitized = ReferenceOutlinePayloadSchema.parse({
      recommendedContentType: primary.contentType,
      summary: primary.summary,
      suggestedH1: primary.suggestedH1,
      sections: primary.sections,
      options: sanitizedOptions,
      ruleReport: {
        passed: report.passed,
        rounds,
        ruleSetVersion: report.ruleSetVersion,
        findings: allFindings,
      },
    });

    const latestCall = await this.db
      .collection<AiCallDoc>(CORE.aiCalls)
      .find({ task: 'competitor_reference_outline' })
      .sort({ _id: -1 })
      .limit(1)
      .next();

    const saved = await this.repo.saveReferenceOutline({
      runId,
      roundId:
        roundId ?? (await this.repo.latestReviewRound(runId))?.id ?? null,
      outline: sanitized,
      model: latestCall?.model ?? 'ai',
      promptVersion,
    });

    return ReferenceOutlineDtoSchema.parse(saved);
  }
}

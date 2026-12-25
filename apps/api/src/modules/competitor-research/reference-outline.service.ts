import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AiEditReferenceOutlineResultSchema,
  ReferenceOutlineDtoSchema,
  ReferenceOutlineGroupSchema,
  ReferenceOutlinePayloadSchema,
  effective,
  type AiEditReferenceOutline,
  type AiEditReferenceOutlineResult,
  type ReferenceOutlineDto,
  type ReferenceOutlineOption,
  type UpdateReferenceOutlineOption,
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
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { CompetitorRepo } from './competitor.repo';
import {
  referenceOutlineRules,
  type ReferenceOutlineRuleInput,
} from './rules/outline.rules';
import { competitorPreflightRules } from './rules/preflight.rules';
import { resolveRunTopicKeyword } from './run-topic';

const PROMPT_FILE = 'competitor-research/reference-outline.md';
const EDIT_PROMPT_FILE = 'competitor-research/edit-outline-item.md';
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

const LlmEditItemSchema = z.object({
  titleOptions: z.array(z.string().min(1)).min(1).max(5).nullable(),
  metaDescription: z.string().min(1).nullable(),
  slug: z.string().min(1).nullable(),
  suggestedH1: z.string().min(1).nullable(),
  summary: z.string().min(1).nullable(),
  replacementSections: z.array(LlmSectionSchema).min(1).max(6).nullable(),
  note: z.string().min(1),
});

@Injectable()
export class ReferenceOutlineService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
    private readonly catalog: CatalogService,
    @Inject(MONGO) private readonly db: Db,
    @Optional() private readonly knowledge: WriterKnowledge | null = null,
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

    const semanticPack = (await this.repo.semanticKeywords?.(runId)) ?? null;
    const selectedSemantic = (semanticPack?.items ?? [])
      .filter((i) => i.selected)
      .slice(0, 20)
      .map((i) => ({ term: i.term, kind: i.kind, category: i.category }));

    const seedKeyword = resolveRunTopicKeyword(
      run,
      candidatePayload.map((c) => c.keyword),
    );
    const competitorDomains = [
      ...(run.researchMode === 'domain' ? [run.focusKeyword] : []),
      ...pages.map((p) => p.domain),
    ];

    const reading = (await this.repo.reading?.(runId))?.synthesis ?? null;

    const productNote =
      (await this.knowledge?.note(seedKeyword)) || '(không có)';

    const askOutline = async (
      errors: string,
    ): Promise<ReferenceOutlineRuleInput> => {
      const raw = await this.ai.call({
        task: 'competitor_reference_outline',
        tier: 'lite',
        promptFile: PROMPT_FILE,
        vars: {
          seed: seedKeyword,
          catalog: catalogContext,
          productNote,
          candidates: JSON.stringify(candidatePayload),
          competitorTopics: JSON.stringify({
            topics,
            lsiAndSemanticKeywords: selectedSemantic,
          }),
          reading: reading ? JSON.stringify(reading) : '(không có)',
          errors: errors || '(không có)',
        },
        schema: LlmOutlineSchema,
        temperature: 0.25,
        maxOutputTokens: 4500,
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
        seedKeyword,
        crawledPageCount,
        allowedCandidateIds,
        allowedUrls,
        competitorDomains,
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

  private resolveOptions(
    existing: ReferenceOutlineDto,
  ): ReferenceOutlineOption[] {
    if (existing.outline.options && existing.outline.options.length > 0) {
      return existing.outline.options;
    }
    return [
      {
        id: 'opt-1',
        contentType: existing.outline.recommendedContentType,
        angle: 'Phương án mặc định',
        targetAudience: 'Khách hàng tìm kiếm sản phẩm',
        summary: existing.outline.summary,
        titleOptions: [existing.outline.suggestedH1],
        suggestedH1: existing.outline.suggestedH1,
        sections: existing.outline.sections,
      },
    ];
  }

  private async evaluateOptions(
    runId: number,
    seedKeyword: string,
    options: ReferenceOutlineOption[],
  ) {
    const [run, pages, allCandidates, domainKeywords] = await Promise.all([
      this.repo.run(runId),
      this.repo.pages(runId),
      this.repo.candidates(runId),
      this.repo.domainKeywords(runId),
    ]);
    const crawledPageCount = pages.filter(
      (p) => Boolean(p.fetchedAt) && !p.crawlError,
    ).length;
    const allowedCandidateIds = new Set(allCandidates.map((c) => c.id));
    const allowedUrls = new Set<string>([
      ...pages.map((p) => p.url),
      ...domainKeywords.map((dk) => dk.url),
      ...allCandidates.flatMap((c) =>
        c.evidence.map((e) => e.url).filter((u): u is string => Boolean(u)),
      ),
    ]);
    const competitorDomains = [
      ...(run?.researchMode === 'domain' ? [run.focusKeyword] : []),
      ...pages.map((p) => p.domain),
    ];

    return {
      allowedCandidateIds,
      allowedUrls,
      report: await runRules(
        referenceOutlineRules,
        {
          seedKeyword,
          crawledPageCount,
          allowedCandidateIds,
          allowedUrls,
          competitorDomains,
          options,
        },
        loadRuleConfig(),
      ),
    };
  }

  /** Lưu thay đổi tay cho 1 phương án dàn ý và chạy lại bộ Rule kiểm duyệt ngay lập tức. */
  async updateOption(
    runId: number,
    input: UpdateReferenceOutlineOption,
  ): Promise<ReferenceOutlineDto> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const existing = await this.repo.referenceOutline(runId);
    if (!existing)
      throw new NotFoundException(`Run ${runId} chưa có dàn ý tham khảo`);

    const currentOptions = this.resolveOptions(existing);
    const idx = currentOptions.findIndex((o) => o.id === input.optionId);
    if (idx < 0)
      throw new NotFoundException(
        `Không tìm thấy phương án dàn ý "${input.optionId}"`,
      );

    const target = currentOptions[idx];
    const updatedOption: ReferenceOutlineOption = {
      ...target,
      titleOptions: input.titleOptions ?? target.titleOptions,
      metaDescription: input.metaDescription ?? target.metaDescription,
      slug: input.slug ? input.slug.toLowerCase() : target.slug,
      suggestedH1: input.suggestedH1 ?? target.suggestedH1,
      summary: input.summary ?? target.summary,
      sections: input.sections ?? target.sections,
    };
    const nextOptions = currentOptions.map((o, i) =>
      i === idx ? updatedOption : o,
    );

    const seedKeyword = resolveRunTopicKeyword(
      run,
      (await this.repo.candidates(runId)).map((c) => effective(c.keyword)),
    );
    const { report } = await this.evaluateOptions(
      runId,
      seedKeyword,
      nextOptions,
    );
    const primary = nextOptions[0];
    const nextPayload = ReferenceOutlinePayloadSchema.parse({
      recommendedContentType: primary.contentType,
      summary: primary.summary,
      suggestedH1: primary.suggestedH1,
      sections: primary.sections,
      options: nextOptions,
      ruleReport: {
        passed: report.passed,
        rounds: existing.outline.ruleReport?.rounds ?? 0,
        ruleSetVersion: report.ruleSetVersion,
        findings: report.findings,
      },
    });

    const saved = await this.repo.saveReferenceOutline({
      runId,
      roundId: existing.roundId,
      outline: nextPayload,
      model: existing.model,
      promptVersion: existing.promptVersion,
    });
    return ReferenceOutlineDtoSchema.parse(saved);
  }

  /** Nhờ AI sửa cục bộ 1 phần (seo_meta / h1 / 1 mục H2-H3) theo yêu cầu, trả bản preview kèm rule check. */
  async aiEditItem(
    runId: number,
    input: AiEditReferenceOutline,
  ): Promise<AiEditReferenceOutlineResult> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const existing = await this.repo.referenceOutline(runId);
    if (!existing)
      throw new NotFoundException(`Run ${runId} chưa có dàn ý tham khảo`);

    const currentOptions = this.resolveOptions(existing);
    const optIdx = currentOptions.findIndex((o) => o.id === input.optionId);
    if (optIdx < 0)
      throw new NotFoundException(
        `Không tìm thấy phương án dàn ý "${input.optionId}"`,
      );
    const option = currentOptions[optIdx];

    let targetSectionIdx = -1;
    if (input.target === 'section') {
      if (!input.sectionId)
        throw new BadRequestException(
          'Cần truyền sectionId khi sửa từng mục dàn ý',
        );
      targetSectionIdx = option.sections.findIndex(
        (s) => s.id === input.sectionId,
      );
      if (targetSectionIdx < 0)
        throw new NotFoundException(
          `Không tìm thấy mục dàn ý "${input.sectionId}"`,
        );
    }

    const company = this.catalog.company();
    const catalogContext = JSON.stringify({
      brand: company.brand || 'Hupuna',
      productGroups: this.catalog
        .groups()
        .slice(0, 20)
        .map((g) => g.name),
      sampleProducts: this.catalog
        .products()
        .slice(0, 30)
        .map((p) => p.name),
    });

    const contextPayload = {
      angle: option.angle,
      targetAudience: option.targetAudience,
      currentSeoMeta: {
        titleOptions: option.titleOptions,
        slug: option.slug ?? null,
        metaDescription: option.metaDescription ?? null,
      },
      currentH1: {
        suggestedH1: option.suggestedH1,
        summary: option.summary,
      },
      targetSection:
        targetSectionIdx >= 0 ? option.sections[targetSectionIdx] : null,
      surroundingHeadings: option.sections.map((s) => ({
        id: s.id,
        tag: s.tag,
        heading: s.heading,
      })),
    };

    const seedKeyword = resolveRunTopicKeyword(
      run,
      (await this.repo.candidates(runId)).map((c) => effective(c.keyword)),
    );

    const aiOut = await this.ai.call({
      task: 'competitor_reference_outline_edit',
      tier: 'lite',
      promptFile: EDIT_PROMPT_FILE,
      vars: {
        seed: seedKeyword,
        contentType: option.contentType,
        target: input.target,
        catalog: catalogContext,
        context: JSON.stringify(contextPayload),
        instruction: input.instruction,
      },
      schema: LlmEditItemSchema,
      temperature: 0.25,
      maxOutputTokens: 1600,
    });

    const { allowedCandidateIds, allowedUrls } = await this.evaluateOptions(
      runId,
      seedKeyword,
      currentOptions,
    );

    let proposedOption: ReferenceOutlineOption = { ...option };
    if (input.target === 'seo_meta') {
      proposedOption = {
        ...option,
        titleOptions:
          aiOut.titleOptions && aiOut.titleOptions.length > 0
            ? [...new Set(aiOut.titleOptions.map((t) => t.trim()))].slice(0, 5)
            : option.titleOptions,
        metaDescription:
          aiOut.metaDescription?.trim() || option.metaDescription,
        slug: aiOut.slug?.trim().toLowerCase() || option.slug,
      };
    } else if (input.target === 'h1') {
      proposedOption = {
        ...option,
        suggestedH1: aiOut.suggestedH1?.trim() || option.suggestedH1,
        summary: aiOut.summary?.trim() || option.summary,
      };
    } else if (input.target === 'section' && targetSectionIdx >= 0) {
      const orig = option.sections[targetSectionIdx];
      const replacements = (aiOut.replacementSections ?? [orig]).map(
        (sec, i) => ({
          ...sec,
          id: i === 0 ? orig.id : `${orig.id}-sub-${i}`,
          candidateIds: [
            ...new Set(
              sec.candidateIds.filter((id) => allowedCandidateIds.has(id)),
            ),
          ],
          evidenceUrls: [
            ...new Set(sec.evidenceUrls.filter((u) => allowedUrls.has(u))),
          ],
        }),
      );
      const nextSections = [...option.sections];
      nextSections.splice(targetSectionIdx, 1, ...replacements);
      proposedOption = { ...option, sections: nextSections };
    }

    const { report } = await this.evaluateOptions(runId, seedKeyword, [
      proposedOption,
    ]);

    return AiEditReferenceOutlineResultSchema.parse({
      optionId: option.id,
      target: input.target,
      sectionId: input.sectionId ?? null,
      proposedOption,
      ruleReport: {
        passed: report.passed,
        rounds: 0,
        ruleSetVersion: report.ruleSetVersion,
        findings: report.findings,
      },
      note: aiOut.note,
    });
  }
}

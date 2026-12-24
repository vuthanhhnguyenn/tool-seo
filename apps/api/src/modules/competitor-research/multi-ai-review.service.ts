import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  ContentTypeSchema,
  FitLevelSchema,
  IntentSchema,
  ReviewVerdictSchema,
  effective,
  type ReviewEstimate,
  type ReviewRoundDto,
} from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ENV, type Env } from '../../core/config/env';
import type { Db } from 'mongodb';
import { CORE, type AiCallDoc } from '../../core/db/collections';
import { nextId } from '../../core/db/counters';
import { MONGO } from '../../core/db/mongo.module';
import { AiSettingsService } from '../../core/llm/ai-settings.service';
import { createProvider } from '../../core/llm/create-provider';
import { OwnerModel } from '../../core/llm/owner-model';
import { runModels } from '../../core/llm/run-models';
import {
  LlmError,
  type LlmProvider,
  type ProviderConfig,
} from '../../core/llm/llm.type';
import { providersFromEnv } from '../../core/llm/providers.config';
import { toStrictSchema } from '../../core/llm/strict-schema';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { deaccent } from '../../core/rules/text/deaccent';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { CompetitorRepo } from './competitor.repo';
import { resolveRunTopicKeyword } from './run-topic';
import { computeConsensus } from './consensus';
import { reviewRules } from './rules/review.rules';

const PROMPT_FILE = 'competitor-research/review-candidates.md';
const PROMPTS_DIR = resolve(__dirname, '../../../prompts');
export const REVIEW_BATCH_SIZE = 6;
export const MAX_REVIEW_CANDIDATES = 18;
const ALL_PROVIDER_NAMES = [
  'opencode',
  'claude',
  'gemini',
  'groq',
  'openrouter',
] as const;
const ruleCfg = loadRuleConfig();

const BatchItemSchema = z.object({
  candidateId: z.number().int().positive(),
  verdict: ReviewVerdictSchema,
  productFit: FitLevelSchema,
  businessFit: FitLevelSchema,
  intent: IntentSchema,
  contentType: ContentTypeSchema,
  reason: z.string().min(1),
  evidenceIds: z.array(z.string()),
});

const BatchOutputSchema = z.object({
  items: z.array(BatchItemSchema),
});

/** Two of the owner's Claude models score apart when the run uses their account. */
const OWNER_REVIEWERS = (['sonnet', 'opus'] as const).map((model) => ({
  model,
  cfg: {
    name: `claude-${model}`,
    baseUrl: '',
    apiKey: '',
    models: {
      write: model,
      lite: model,
      cluster: model,
      judge: model,
      plan: model,
    },
    rpm: 0,
  } as ProviderConfig,
}));

export type ProviderFactory = (cfg: ProviderConfig) => LlmProvider;

function wrapData(name: string, value: string): string {
  return `<du_lieu ten="${name}">${value.replace(/<\/?du_lieu[^>]*>/gi, '[thẻ bị loại]')}</du_lieu>`;
}

@Injectable()
export class MultiAiReviewService {
  /** Overridable in tests so no real provider API is ever called. */
  public providerFactory: ProviderFactory = createProvider;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(MONGO) private readonly db: Db,
    private readonly repo: CompetitorRepo,
    private readonly catalog: CatalogService,
    @Optional()
    @Inject(AiSettingsService)
    private readonly aiSettings: AiSettingsService | null = null,
    @Optional() private readonly owner: OwnerModel | null = null,
    @Optional() private readonly knowledge: WriterKnowledge | null = null,
  ) {}

  /** Models ticked for this step go first; without them the owner's Claude does the scoring. */
  private usesOwner(): boolean {
    const picked = runModels();
    return Boolean(
      this.owner && picked?.claude && !picked.reviewModels?.length,
    );
  }

  private clientFor(cfg: ProviderConfig): LlmProvider {
    const reviewer = OWNER_REVIEWERS.find((r) => r.cfg === cfg);
    if (!reviewer) return this.providerFactory(cfg);
    return { generate: (req) => this.owner!.generate(reviewer.model, req) };
  }

  /** The models chosen on the admin page, or every provider that has a key. */
  async configuredProviders(): Promise<ProviderConfig[]> {
    if (this.usesOwner()) return OWNER_REVIEWERS.map((r) => r.cfg);
    if (this.aiSettings)
      return this.aiSettings.configsForTask('competitor_candidate_review');
    try {
      return providersFromEnv(this.env);
    } catch {
      return [];
    }
  }

  async estimate(runId: number): Promise<ReviewEstimate> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const configured = await this.configuredProviders();
    const configuredNames = new Set<string>(configured.map((p) => p.name));
    const chosen =
      this.usesOwner() ||
      ((await this.aiSettings?.hasRoute('competitor_candidate_review')) ??
        false);
    // Leaving a provider out on purpose is not a missing configuration.
    const missingProviders = chosen
      ? []
      : ALL_PROVIDER_NAMES.filter((n) => !configuredNames.has(n));
    const allCandidates = await this.repo.candidates(runId);
    const candidateCount = this.selectReviewShortlist(allCandidates).length;
    const batches =
      candidateCount === 0 ? 0 : Math.ceil(candidateCount / REVIEW_BATCH_SIZE);
    const plannedCalls = configured.length * batches;
    const independent = configured.length >= 2;

    let warning: string;
    if (this.usesOwner()) {
      warning = `Claude Sonnet và Claude Opus của bạn chấm độc lập ${candidateCount}/${allCandidates.length} từ tiềm năng (${plannedCalls} lượt), rồi tool so kết quả. Tính vào gói Claude của bạn, không tốn khóa API.`;
    } else if (configured.length === 0) {
      warning =
        'Chưa cấu hình API key AI nào (OPENCODE_API_KEY, GEMINI_API_KEY, GROQ_API_KEY hoặc OPENROUTER_API_KEY). Thêm key ở trang Quản trị AI.';
    } else if (configured.length === 1) {
      warning = `Chỉ có 1 provider (${configured[0].name}) được cấu hình; dự kiến chấm nhanh top ${candidateCount}/${allCandidates.length} từ (${plannedCalls} lượt) + 1 lượt tổng hợp dàn ý. Kết quả sẽ là partial.`;
    } else {
      warning = `Sẽ gọi độc lập ${configured.length} provider (${configured.map((p) => p.name).join(', ')}) cho top ${candidateCount}/${allCandidates.length} từ tiềm năng (${batches} lô × ${configured.length} = ${plannedCalls} lượt) + 1 lượt tổng hợp dàn ý.`;
    }

    return {
      providers: configured.map((p) => ({
        name: p.name,
        model: p.models.lite,
      })),
      missingProviders,
      candidateCount,
      batches,
      plannedCalls,
      independent,
      warning,
    };
  }

  async runRound(
    runId: number,
    roundId: number,
    onProgress?: (pct: number) => void | Promise<void>,
  ): Promise<ReviewRoundDto> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const configured = await this.configuredProviders();
    const allCandidates = await this.repo.candidates(runId);

    if (configured.length === 0) {
      await this.repo.finishReviewRound(
        roundId,
        'failed',
        'Chưa cấu hình API key AI nào',
      );
      return (await this.repo.reviewRound(roundId))!;
    }
    if (allCandidates.length === 0) {
      await this.repo.finishReviewRound(
        roundId,
        'failed',
        'Chưa có từ khóa ứng viên để đánh giá',
      );
      return (await this.repo.reviewRound(roundId))!;
    }

    const candidates = this.selectReviewShortlist(allCandidates);

    await this.repo.setReviewRoundStatus(roundId, 'running');
    const promptRaw = readFileSync(resolve(PROMPTS_DIR, PROMPT_FILE), 'utf8');
    const promptVersion = createHash('sha256')
      .update(promptRaw)
      .digest('hex')
      .slice(0, 12);
    const [systemPart, ...bodyParts] = promptRaw.split(/^---\s*$/m);
    const systemPrompt = systemPart.trim();
    const bodyTemplate = bodyParts.join('---').trim();
    const jsonSchema = toStrictSchema(BatchOutputSchema);

    const catalogContext = this.buildCatalogContext();
    const productNote =
      (await this.knowledge?.note(resolveRunTopicKeyword(run))) || '(không có)';
    const instances = configured.map((cfg) => ({
      cfg,
      model: `${cfg.name}/${cfg.models.lite}`,
      client: this.clientFor(cfg),
    }));

    const batches: (typeof candidates)[] = [];
    for (let i = 0; i < candidates.length; i += REVIEW_BATCH_SIZE) {
      batches.push(candidates.slice(i, i + REVIEW_BATCH_SIZE));
    }

    const preparedBatches = batches.map((batch, batchIdx) => {
      const payload = batch.map((c) => {
        const competitorDomains = [
          ...new Set(c.evidence.map((e) => e.domain).filter(Boolean)),
        ];
        return {
          candidateId: c.id,
          keyword: effective(c.keyword),
          intentHint: c.intentHint,
          competitorDomainCount: competitorDomains.length,
          competitorDomains: competitorDomains.slice(0, 5),
          hupunaCovered: c.hupunaCoverage?.covered ?? null,
          evidence: c.evidence.slice(0, 3).map((e) => ({
            id: e.id,
            source: e.source,
            text: e.text.slice(0, 120),
            url: e.url,
            domain: e.domain,
            pageKind: e.pageKind,
            pageIntent: e.pageIntent,
          })),
          metrics: c.metrics,
        };
      });
      const prompt = bodyTemplate
        .replace(/\{\{catalog\}\}/g, () => wrapData('catalog', catalogContext))
        .replace(/\{\{productNote\}\}/g, () =>
          wrapData('productNote', productNote),
        )
        .replace(
          /\{\{candidates\}\}/g,
          wrapData('candidates', JSON.stringify(payload)),
        );
      return {
        batchIdx,
        batch,
        prompt,
        batchById: new Map(batch.map((c) => [c.id, c])),
      };
    });

    const totalCalls = preparedBatches.length * instances.length;
    let completedCalls = 0;
    let okCalls = 0;
    const providersWithOk = new Set<string>();

    // Run every configured provider independently in parallel across its own batches,
    // so a slow provider never stalls fast providers (Claude/Gemini/Groq).
    await Promise.allSettled(
      instances.map(async ({ cfg, model, client }) => {
        for (const { batchIdx, batch, prompt, batchById } of preparedBatches) {
          const startedAt = new Date().toISOString();
          let rawOutput: string | null = null;
          let resolvedModel = model;
          try {
            let res;
            try {
              res = await client.generate({
                tier: 'lite',
                system: systemPrompt,
                prompt,
                schemaName: 'competitor_candidate_review',
                jsonSchema,
                temperature: 0.1,
                maxOutputTokens: 3200,
              });
            } catch (firstErr) {
              if (
                firstErr instanceof LlmError &&
                (firstErr.code === 'SCHEMA' || firstErr.code === 'EMPTY')
              ) {
                // Retry once for transient Groq/OpenAI-compat json_validate_failed or truncated JSON
                res = await client.generate({
                  tier: 'lite',
                  system: systemPrompt,
                  prompt,
                  schemaName: 'competitor_candidate_review',
                  jsonSchema,
                  temperature: 0.2,
                  maxOutputTokens: 3200,
                });
              } else {
                throw firstErr;
              }
            }
            rawOutput = res.text;
            resolvedModel = res.model || model;

            let json: unknown;
            try {
              json = JSON.parse(res.text);
            } catch {
              await this.logAiCall(
                resolvedModel,
                promptVersion,
                systemPrompt,
                prompt,
                rawOutput,
                false,
                'JSON không hợp lệ',
              );
              await this.repo.addReviewCall({
                roundId,
                provider: cfg.name,
                model: resolvedModel,
                batch: batchIdx,
                status: 'invalid',
                validItems: 0,
                invalidItems: batch.length,
                error: 'Phản hồi không phải JSON hợp lệ',
                promptVersion,
                startedAt,
                finishedAt: new Date().toISOString(),
              });
              continue;
            }

            const parsed = BatchOutputSchema.safeParse(json);
            if (!parsed.success) {
              const issueText = parsed.error.issues
                .map((i) => `${i.path.join('.')}: ${i.message}`)
                .join('; ');
              await this.logAiCall(
                resolvedModel,
                promptVersion,
                systemPrompt,
                prompt,
                rawOutput,
                false,
                issueText,
              );
              await this.repo.addReviewCall({
                roundId,
                provider: cfg.name,
                model: resolvedModel,
                batch: batchIdx,
                status: 'invalid',
                validItems: 0,
                invalidItems: batch.length,
                error: `Schema không hợp lệ: ${issueText.slice(0, 300)}`,
                promptVersion,
                startedAt,
                finishedAt: new Date().toISOString(),
              });
              continue;
            }

            const batchDomains = [
              ...new Set(
                batch
                  .flatMap((c) => c.evidence.map((e) => e.domain))
                  .filter((d): d is string => Boolean(d)),
              ),
            ];
            const ruleCheck = await runRules(
              reviewRules,
              {
                seedKeyword:
                  run.researchMode === 'domain'
                    ? (run.secondaryKeywords[0] ?? '')
                    : run.focusKeyword,
                secondaryKeywords:
                  run.researchMode === 'domain' ? [] : run.secondaryKeywords,
                competitorDomains: batchDomains,
                candidates: batch.map((c) => ({
                  id: c.id,
                  keyword: effective(c.keyword),
                  hasMetrics: c.metrics.length > 0,
                  evidenceIds: c.evidence.map((e) => e.id),
                })),
                items: parsed.data.items.map((item) => {
                  const cand = batchById.get(item.candidateId);
                  const allowed = new Set(
                    cand ? cand.evidence.map((e) => e.id) : [],
                  );
                  return {
                    candidateId: item.candidateId,
                    verdict: item.verdict,
                    reason: item.reason,
                    evidenceIds: item.evidenceIds.filter((id) =>
                      allowed.has(id),
                    ),
                  };
                }),
              },
              ruleCfg,
            );
            const blockedIds = new Set(
              ruleCheck.findings
                .filter((f) => f.level === 'H' || f.level === 'B')
                .map((f) => Number(f.quote)),
            );

            let validItems = 0;
            let invalidItems = 0;
            const seen = new Set<number>();
            for (const item of parsed.data.items) {
              const candidate = batchById.get(item.candidateId);
              if (
                !candidate ||
                seen.has(item.candidateId) ||
                blockedIds.has(item.candidateId)
              ) {
                invalidItems++;
                continue;
              }
              seen.add(item.candidateId);

              const allowedEvIds = new Set(candidate.evidence.map((e) => e.id));
              const safeEvidenceIds = item.evidenceIds.filter((id) =>
                allowedEvIds.has(id),
              );

              await this.repo.upsertCandidateReview({
                candidateId: candidate.id,
                roundId,
                provider: cfg.name,
                model: resolvedModel,
                verdict: item.verdict,
                productFit: item.productFit,
                businessFit: item.businessFit,
                intent: item.intent,
                contentType: item.contentType,
                reason: item.reason.trim(),
                evidenceIds: safeEvidenceIds,
              });
              validItems++;
            }

            const ruleSummary =
              ruleCheck.findings.length > 0
                ? ruleCheck.findings
                    .slice(0, 3)
                    .map((f) => `${f.ruleId}: ${f.message}`)
                    .join('; ')
                : null;

            await this.logAiCall(
              resolvedModel,
              promptVersion,
              systemPrompt,
              prompt,
              rawOutput,
              validItems > 0,
              validItems === 0
                ? (ruleSummary ?? 'Không có item hợp lệ trong batch')
                : null,
            );
            await this.repo.addReviewCall({
              roundId,
              provider: cfg.name,
              model: resolvedModel,
              batch: batchIdx,
              status: validItems > 0 ? 'ok' : 'invalid',
              validItems,
              invalidItems,
              error:
                validItems === 0
                  ? (ruleSummary ??
                    'Không có đánh giá hợp lệ nào khớp danh sách ứng viên')
                  : null,
              promptVersion,
              startedAt,
              finishedAt: new Date().toISOString(),
            });

            if (validItems > 0) {
              okCalls++;
              providersWithOk.add(cfg.name);
            }
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            await this.logAiCall(
              resolvedModel,
              promptVersion,
              systemPrompt,
              prompt,
              rawOutput,
              false,
              msg,
            );
            await this.repo.addReviewCall({
              roundId,
              provider: cfg.name,
              model: resolvedModel,
              batch: batchIdx,
              status: 'failed',
              validItems: 0,
              invalidItems: batch.length,
              error: msg.slice(0, 300),
              promptVersion,
              startedAt,
              finishedAt: new Date().toISOString(),
            });
          } finally {
            completedCalls++;
            await onProgress?.(
              Math.min(95, Math.round((completedCalls / totalCalls) * 90) + 5),
            );
          }
        }
      }),
    );

    // Recompute consensus for every candidate in this run from this round's reviews
    const reviewsByCandidate = await this.repo.reviewsForRound(roundId);
    for (const c of candidates) {
      const reviews = reviewsByCandidate.get(c.id) ?? [];
      const consensus = computeConsensus({
        reviews: reviews.map((r) => ({
          provider: r.provider,
          model: r.model,
          verdict: r.verdict,
          productFit: r.productFit,
          businessFit: r.businessFit,
          intent: r.intent,
          contentType: r.contentType,
          reason: r.reason,
          evidenceIds: r.evidenceIds,
        })),
        evidence: c.evidence,
        reviewersTotal: configured.length,
      });

      await this.repo.updateCandidateConsensus(c.id, consensus, {
        intentAi: consensus.intent ?? c.intent.ai,
        contentTypeAi: consensus.contentType ?? c.contentType.ai,
      });
    }

    const roundStatus =
      okCalls === 0
        ? 'failed'
        : okCalls === totalCalls && providersWithOk.size >= 2
          ? 'done'
          : 'partial';

    const roundError =
      okCalls === 0
        ? 'Tất cả AI provider đều thất bại hoặc trả về dữ liệu không hợp lệ'
        : providersWithOk.size < 2
          ? 'Chỉ có 1 provider đánh giá thành công; kết quả chưa đủ đồng thuận đa AI'
          : null;

    await this.repo.finishReviewRound(roundId, roundStatus, roundError);
    await onProgress?.(100);
    return (await this.repo.reviewRound(roundId))!;
  }

  /** Fast local catalog-overlap pre-filter; always includes user-added manual keywords. */
  private selectReviewShortlist<
    T extends {
      id: number;
      normalizedKey: string;
      evidence: { source: string; url: string | null }[];
      metrics: { name: string; value: number }[];
    },
  >(all: T[]): T[] {
    const manual = all.filter((c) =>
      c.evidence.some((e) => e.source === 'manual'),
    );
    const manualIds = new Set(manual.map((c) => c.id));
    const cap = Math.max(
      MAX_REVIEW_CANDIDATES,
      Math.min(manual.length + 12, 30),
    );
    if (all.length <= cap) return all;

    const catalogTokens = new Set(
      [
        ...this.catalog.groups().map((g) => g.name),
        ...this.catalog.products().map((p) => p.name),
      ]
        .flatMap((t) =>
          deaccent(t)
            .replace(/[^a-z0-9]+/g, ' ')
            .split(/\s+/),
        )
        .filter((w) => w.length >= 3),
    );
    const scoreOf = (c: T) => {
      const words = c.normalizedKey.split(/\s+/).filter((w) => w.length >= 2);
      const catalogHits = words.filter((w) => catalogTokens.has(w)).length;
      const isManual = manualIds.has(c.id) ? 50 : 0;
      const isSeed = c.evidence.some((e) => e.source === 'seed') ? 25 : 0;
      const uniqueUrls = new Set(c.evidence.map((e) => e.url).filter(Boolean))
        .size;
      const hasVol = c.metrics.some((m) => m.name === 'search_volume') ? 5 : 0;
      return isManual + isSeed + catalogHits * 6 + uniqueUrls * 4 + hasVol;
    };
    return [...all]
      .sort((a, b) => scoreOf(b) - scoreOf(a) || a.id - b.id)
      .slice(0, cap);
  }

  private buildCatalogContext(): string {
    const company = this.catalog.company();
    const groups = this.catalog.groups().slice(0, 25);
    const products = this.catalog.products().slice(0, 40);
    return JSON.stringify({
      brand: company.brand || 'Hupuna',
      deliveryAreas: company.deliveryAreas,
      productGroups: groups.map((g) => g.name),
      sampleProducts: products.map((p) => p.name),
    });
  }

  private async logAiCall(
    model: string,
    promptVersion: string,
    system: string,
    prompt: string,
    output: string | null,
    ok: boolean,
    error: string | null,
  ): Promise<void> {
    await this.db.collection<AiCallDoc>(CORE.aiCalls).insertOne({
      _id: await nextId(this.db, CORE.aiCalls),
      task: 'competitor_candidate_review',
      model,
      promptVersion,
      ruleSetVersion: null,
      input: JSON.stringify({ system, prompt: prompt.slice(0, 4000) }),
      output,
      ok,
      error,
      createdAt: new Date().toISOString(),
    });
  }
}

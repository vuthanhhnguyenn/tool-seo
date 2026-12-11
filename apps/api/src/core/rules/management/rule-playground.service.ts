import {
  BadRequestException,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import {
  RulePlaygroundChatResponseSchema,
  RuleStressTestResponseSchema,
  type ManagedRule,
  type ManagedRuleLevel,
  type RulePlaygroundActionProposal,
  type RulePlaygroundChatRequest,
  type RulePlaygroundChatResponse,
  type RulePlaygroundContext,
  type RulePlaygroundScope,
  type RuleSandboxResult,
  type RuleStressTestCaseResult,
  type RuleStressTestRequest,
  type RuleStressTestResponse,
} from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../llm/ai-call.service';
import { classifyRules } from '../../../modules/competitor-research/rules/classify.rules';
import { referenceOutlineRules } from '../../../modules/competitor-research/rules/outline.rules';
import { reviewRules } from '../../../modules/competitor-research/rules/review.rules';
import { sourceRules } from '../article/source.rules';
import { structureRules, type ArticleCheckInput } from '../article/structure.rules';
import { styleRules } from '../article/style.rules';
import { surfaceRules } from '../article/surface.rules';
import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { Rule } from '../engine/types';
import { htmlRules } from '../export/html.rules';
import { outlineRules } from '../outline/outline.rules';
import type { Outline } from '../outline/outline.type';
import { RuleManagementService } from './rule-management.service';
import { PHRASE_GROUP_META, getRuleRegistry } from './rule-registry';

const VALID_PHRASE_KEYS = new Set(PHRASE_GROUP_META.map((g) => g.key));

const AiProposalSchema = z.object({
  type: z.enum(['add_phrase', 'remove_phrase', 'update_rule']),
  label: z.string().min(1),
  reason: z.string().min(5),
  phraseGroupKey: z.string().nullable(),
  phrase: z.string().nullable(),
  ruleKey: z.string().nullable(),
  enabled: z.boolean().nullable(),
  level: z.enum(['H', 'B', 'W']).nullable(),
});

const AiChatOutputSchema = z.object({
  reply: z.string().min(1),
  proposals: z.array(AiProposalSchema),
});

const AiStressGenOutputSchema = z.object({
  cases: z.array(
    z.object({
      id: z.string().min(1),
      label: z.string().min(1),
      sampleText: z.string().min(5),
      expected: z.enum(['fail', 'pass']),
      suggestedMissingPhrase: z.string().nullable(),
      suggestedPhraseGroup: z.string().nullable(),
    }),
  ),
});

const DEFAULT_CTX: RulePlaygroundContext = {
  focusKeyword: 'hộp carton đóng hàng',
  facts: '',
  competitorSample: '',
};

/** Build a realistic ArticleCheckInput from any pasted Vietnamese paragraph/article snippet. */
function buildArticleInput(
  rawText: string,
  ctx: RulePlaygroundContext,
): ArticleCheckInput {
  const focus = ctx.focusKeyword.trim() || 'hộp carton đóng hàng';
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let title = `${focus} chất lượng tại xưởng Hupuna cho shop online`;
  let intro = rawText.trim();
  const sections: ArticleCheckInput['draft']['sections'] = [];

  // Parse markdown headings if the user pasted structured content
  let currentHeading: string | null = null;
  let currentLevel: 2 | 3 = 2;
  let currentBody: string[] = [];
  const introLines: string[] = [];

  for (const line of lines) {
    const h1m = line.match(/^#\s+(.+)$/);
    const h2m = line.match(/^##\s+(.+)$/);
    const h3m = line.match(/^###\s+(.+)$/);
    if (h1m) {
      title = h1m[1].trim();
    } else if (h2m || h3m) {
      if (currentHeading !== null) {
        sections.push({
          heading: currentHeading,
          level: currentLevel,
          text: currentBody.join('\n').trim() || rawText.trim(),
        });
      }
      currentHeading = (h2m ? h2m[1] : h3m![1]).trim();
      currentLevel = h2m ? 2 : 3;
      currentBody = [];
    } else if (currentHeading !== null) {
      currentBody.push(line);
    } else {
      introLines.push(line);
    }
  }
  if (currentHeading !== null) {
    sections.push({
      heading: currentHeading,
      level: currentLevel,
      text: currentBody.join('\n').trim() || rawText.trim(),
    });
  }

  if (sections.length > 0) {
    intro = introLines.join('\n\n').trim() || rawText.trim();
  } else {
    // Plain paragraph pasted: include in both intro and one section so opening, body & ending rules all inspect it cleanly
    intro = rawText.trim();
    sections.push({
      heading: `Cách chọn ${focus} phù hợp`,
      level: 2,
      text: rawText.trim(),
    });
  }

  return {
    draft: {
      title,
      meta: `${focus} đa dạng kích thước 3 lớp, 5 lớp tại xưởng Hupuna, phù hợp đóng gói vận chuyển an toàn và tiết kiệm chi phí.`,
      slug: 'hop-carton-dong-hang',
      focusKeyword: focus,
      secondary: {},
      intro,
      sections,
      claims: [],
    },
    facts: ctx.facts,
    catalogText:
      ctx.facts ||
      'Hupuna chuyên sản xuất và cung cấp hộp carton, thùng carton 3 lớp, 5 lớp, băng keo đóng hàng, màng PE quấn pallet tại Việt Nam.',
    terms: [],
    longTail: [],
    competitorTexts: ctx.competitorSample ? [ctx.competitorSample] : [],
  };
}

/** Build an Outline object from pasted headings/title/meta text. */
function buildOutlineInput(
  rawText: string,
  ctx: RulePlaygroundContext,
): Outline {
  const focus = ctx.focusKeyword.trim() || 'hộp carton đóng hàng';
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const headings: { heading: string; level: 2 | 3 }[] = [];
  let titleCandidate =
    lines.find((l) => !l.startsWith('#') && l.length >= 15) ??
    lines[0] ??
    `${focus} chuẩn kích thước cho shop online`;

  for (const line of lines) {
    const h3 = line.match(/^###\s+(.+)$/);
    const h2 = line.match(/^##\s+(.+)$/);
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) {
      titleCandidate = h1[1].trim();
    } else if (h3) {
      headings.push({ heading: h3[1].trim(), level: 3 });
    } else if (h2) {
      headings.push({ heading: h2[1].trim(), level: 2 });
    } else if (lines.length > 1) {
      headings.push({ heading: line.replace(/^[-*•\d.)]+\s*/, ''), level: 2 });
    }
  }

  if (headings.length === 0) {
    headings.push({ heading: titleCandidate, level: 2 });
  }

  return {
    titles: [titleCandidate, titleCandidate, titleCandidate],
    meta:
      rawText.length >= 80 && rawText.length <= 220
        ? rawText.trim()
        : `${focus} đa dạng quy cách 3 lớp, 5 lớp tại Hupuna. Xem hướng dẫn chọn kích thước và nhận tư vấn quy cách đóng gói.`,
    slug: 'hop-carton-dong-hang',
    focusKeyword: focus,
    sections: headings.map((h) => ({
      heading: h.heading,
      level: h.level,
      angle: `Giải đáp chi tiết về ${h.heading}`,
      mustCover: [],
      secondary: [],
      terms: [],
      needsData: [],
      targetWords: 200,
    })),
    faq: [],
    reader: 'Chủ shop và bộ phận mua hàng đóng gói',
    articleGoal: 'Chọn đúng quy cách hộp carton phù hợp nhu cầu',
    entities: [focus],
  };
}

function sanitizeProposals(
  raw: z.infer<typeof AiProposalSchema>[],
): RulePlaygroundActionProposal[] {
  const validRuleKeys = new Set(getRuleRegistry().map((r) => r.key));
  const out: RulePlaygroundActionProposal[] = [];

  for (const p of raw.slice(0, 2)) {
    if (p.type === 'add_phrase' || p.type === 'remove_phrase') {
      if (
        !p.phraseGroupKey ||
        !VALID_PHRASE_KEYS.has(p.phraseGroupKey) ||
        !p.phrase?.trim()
      ) {
        continue;
      }
      out.push({
        type: p.type,
        label: p.label,
        reason: p.reason,
        phraseGroupKey: p.phraseGroupKey,
        phrase: p.phrase.trim(),
        ruleKey: null,
        enabled: null,
        level: null,
      });
    } else if (p.type === 'update_rule') {
      if (!p.ruleKey || !validRuleKeys.has(p.ruleKey)) continue;
      if (p.enabled === null && p.level === null) continue;
      out.push({
        type: 'update_rule',
        label: p.label,
        reason: p.reason,
        phraseGroupKey: null,
        phrase: null,
        ruleKey: p.ruleKey,
        enabled: p.enabled,
        level: p.level,
      });
    }
  }
  return out;
}

@Injectable()
export class RulePlaygroundService {
  constructor(
    private readonly management: RuleManagementService,
    @Optional()
    @Inject(AiCallService)
    private readonly ai: AiCallService | null = null,
  ) {}

  /** Run the REAL rule engine in Sandbox mode (never records dirty execution stats). */
  async runSandbox(
    scope: RulePlaygroundScope,
    sampleText: string,
    ctxInput?: Partial<RulePlaygroundContext>,
  ): Promise<RuleSandboxResult> {
    const ctx: RulePlaygroundContext = {
      focusKeyword: ctxInput?.focusKeyword?.trim() || DEFAULT_CTX.focusKeyword,
      facts: ctxInput?.facts?.trim() ?? '',
      competitorSample: ctxInput?.competitorSample?.trim() ?? '',
    };
    const cfg = loadRuleConfig();

    const toFindings = (
      findings: {
        ruleId: string;
        level: ManagedRuleLevel;
        quote?: string;
        message: string;
      }[],
    ) =>
      findings.map((f) => ({
        ruleId: f.ruleId,
        level: f.level,
        quote: f.quote ?? null,
        message: f.message,
      }));

    if (scope.mode === 'suite') {
      const suite = scope.suite ?? 'article';
      if (suite === 'article') {
        const input = buildArticleInput(sampleText, ctx);
        const [r1, r2, r3, r4] = await Promise.all([
          runRules(surfaceRules, input, cfg, 5000, {
            recordExecution: false,
          }),
          runRules(styleRules, input, cfg, 5000, {
            recordExecution: false,
          }),
          runRules(structureRules, input, cfg, 5000, {
            recordExecution: false,
          }),
          runRules(sourceRules, input, cfg, 5000, { recordExecution: false }),
        ]);
        const findings = [
          ...r1.findings,
          ...r2.findings,
          ...r3.findings,
          ...r4.findings,
        ];
        const checkedIds = [
          ...surfaceRules,
          ...styleRules,
          ...structureRules,
          ...sourceRules,
        ].map((r) => r.id);
        return {
          supported: true,
          passed: !findings.some((f) => f.level === 'H' || f.level === 'B'),
          checkedRuleIds: [...new Set(checkedIds)],
          findings: toFindings(findings),
          note: null,
        };
      }
      if (suite === 'outline') {
        const outline = buildOutlineInput(sampleText, ctx);
        const report = await runRules(outlineRules, outline, cfg, 5000, {
          recordExecution: false,
        });
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: outlineRules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      // competitor suite
      const reviewInput = {
        seedKeyword: ctx?.focusKeyword ?? '',
        candidates: [
          {
            id: 1,
            keyword: sampleText.trim(),
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
        ],
        items: [
          {
            candidateId: 1,
            verdict: 'fit',
            reason: sampleText.trim(),
            evidenceIds: ['ev-1'],
          },
        ],
      };
      const report = await runRules(reviewRules, reviewInput, cfg, 5000, {
        recordExecution: false,
      });
      return {
        supported: true,
        passed: report.passed,
        checkedRuleIds: reviewRules.map((r) => r.id),
        findings: toFindings(report.findings),
        note: 'Đang chạy bộ rule kiểm soát đánh giá đối thủ (G-01, G-04, G-14, CO-07).',
      };
    }

    // Single rule mode
    if (!scope.ruleKey) {
      throw new BadRequestException('Vui lòng chọn rule cần kiểm thử');
    }
    const entry = getRuleRegistry().find((r) => r.key === scope.ruleKey);
    if (!entry) {
      throw new BadRequestException(`Không tìm thấy rule "${scope.ruleKey}"`);
    }

    const pickById = <I>(list: Rule<I>[]) =>
      list.filter((r) => r.id === entry.id);

    if (entry.module === 'article') {
      const input = buildArticleInput(sampleText, ctx);
      if (entry.step === 'surface') {
        const rules = pickById(surfaceRules);
        const report = await runRules(rules, input, cfg, 5000, {
          recordExecution: false,
        });
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      if (entry.step === 'style') {
        const rules = pickById(styleRules);
        const report = await runRules(rules, input, cfg, 5000, {
          recordExecution: false,
        });
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      if (entry.step === 'structure') {
        const rules = pickById(structureRules);
        const report = await runRules(rules, input, cfg, 5000, {
          recordExecution: false,
        });
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      if (entry.step === 'source') {
        const rules = pickById(sourceRules);
        const report = await runRules(rules, input, cfg, 5000, {
          recordExecution: false,
        });
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
    }

    if (entry.module === 'outline' && entry.step === 'outline') {
      const rules = pickById(outlineRules);
      const outline = buildOutlineInput(sampleText, ctx);
      const report = await runRules(rules, outline, cfg, 5000, {
        recordExecution: false,
      });
      return {
        supported: true,
        passed: report.passed,
        checkedRuleIds: rules.map((r) => r.id),
        findings: toFindings(report.findings),
        note: null,
      };
    }

    if (entry.module === 'competitor_research') {
      if (entry.step === 'review') {
        const rules = pickById(reviewRules);
        const report = await runRules(
          rules,
          {
            seedKeyword: ctx?.focusKeyword ?? '',
            candidates: [
              {
                id: 1,
                keyword: sampleText.trim(),
                hasMetrics: false,
                evidenceIds: ['ev-1'],
              },
            ],
            items: [
              {
                candidateId: 1,
                verdict: 'fit',
                reason: sampleText.trim(),
                evidenceIds: ['ev-1'],
              },
            ],
          },
          cfg,
          5000,
          { recordExecution: false },
        );
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      if (entry.step === 'classify') {
        const rules = pickById(classifyRules);
        const report = await runRules(
          rules,
          {
            inputPageIds: [1],
            items: [
              {
                pageId: 1,
                kind: 'news_blog',
                intent: 'informational',
                confidence: 0.9,
                reason: sampleText.trim(),
              },
            ],
          },
          cfg,
          5000,
          { recordExecution: false },
        );
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
      if (entry.step === 'outline') {
        const rules = pickById(referenceOutlineRules);
        const outline = buildOutlineInput(sampleText, ctx);
        const report = await runRules(
          rules,
          {
            seedKeyword: outline.focusKeyword,
            crawledPageCount: 5,
            allowedCandidateIds: new Set([1]),
            allowedUrls: new Set(['https://example.com']),
            options: [
              {
                id: 'opt-1',
                contentType: 'blog',
                angle: 'Hướng dẫn chọn quy cách',
                targetAudience: 'Chủ shop & doanh nghiệp đóng gói',
                summary: sampleText.trim().slice(0, 160),
                titleOptions: [outline.titles[0]],
                metaDescription: outline.meta,
                slug: outline.slug,
                suggestedH1: outline.titles[0],
                sections: outline.sections.map((s, idx) => ({
                  id: `sec-${idx + 1}`,
                  tag: (s.level === 3 ? 'h3' : 'h2') as 'h2' | 'h3',
                  heading: s.heading,
                  group: 'mandatory' as const,
                  reason: sampleText.trim().slice(0, 120),
                  candidateIds: [1],
                  evidenceUrls: ['https://example.com'],
                })),
              },
            ],
          },
          cfg,
          5000,
          { recordExecution: false },
        );
        return {
          supported: true,
          passed: report.passed,
          checkedRuleIds: rules.map((r) => r.id),
          findings: toFindings(report.findings),
          note: null,
        };
      }
    }

    if (entry.module === 'export_edit' && entry.step === 'export') {
      const rules = pickById(htmlRules);
      const report = await runRules(rules, sampleText, cfg, 5000, {
        recordExecution: false,
      });
      return {
        supported: true,
        passed: report.passed,
        checkedRuleIds: rules.map((r) => r.id),
        findings: toFindings(report.findings),
        note: null,
      };
    }

    return {
      supported: false,
      passed: true,
      checkedRuleIds: [],
      findings: [],
      note: `Rule ${entry.id} (${entry.module}/${entry.step}) là rule kiểm tra cấu trúc pipeline hoặc AI Judge ngữ nghĩa nên không chạy sandbox văn bản đơn lẻ — Trợ lý AI sẽ giải thích và đánh giá trực tiếp theo định nghĩa rule.`,
    };
  }

  private async buildRuleContextString(
    scope: RulePlaygroundScope,
  ): Promise<{ summary: string; contextText: string; rules: ManagedRule[] }> {
    const allRules = (await this.management.listRules({ days: 30 })).items;
    const phrases = await this.management.listPhraseGroups();

    let selected: ManagedRule[];
    let summary: string;

    if (scope.mode === 'single' && scope.ruleKey) {
      selected = allRules.filter((r) => r.key === scope.ruleKey);
      const r = selected[0];
      summary = r ? `${r.id} · ${r.title}` : scope.ruleKey;
    } else {
      const suite = scope.suite ?? 'article';
      const mod =
        suite === 'article'
          ? 'article'
          : suite === 'outline'
            ? 'outline'
            : 'competitor_research';
      selected = allRules.filter((r) => r.module === mod);
      summary =
        suite === 'article'
          ? `Bộ rule Viết bài (${selected.length} rules)`
          : suite === 'outline'
            ? `Bộ rule Dàn ý (${selected.length} rules)`
            : `Bộ rule Nghiên cứu đối thủ (${selected.length} rules)`;
    }

    const rulesBlock = selected
      .slice(0, 35)
      .map(
        (r) =>
          `- [${r.key}] ${r.id} (${r.enabled ? 'Đang BẬT' : 'Đang TẮT'}, mức ${r.level}, mặc định ${r.defaultLevel}): ${r.title} — ${r.description} | 30 ngày: ${r.stats.totalChecks} lượt, ${r.stats.failedCount} lỗi, đạt ${r.stats.passRate ?? 'chưa có'}%${r.note ? ` | Ghi chú: ${r.note}` : ''}`,
      )
      .join('\n');

    const phrasesBlock = phrases
      .map(
        (g) =>
          `- ${g.key} (${g.label}, ${g.items.length} mục): ${g.items.slice(0, 15).join(', ')}${g.items.length > 15 ? ', ...' : ''}`,
      )
      .join('\n');

    return {
      summary,
      rules: selected,
      contextText: `Phạm vi: ${summary}\n\nChi tiết Rule:\n${rulesBlock}\n\nTừ điển cụm từ hiện tại:\n${phrasesBlock}`,
    };
  }

  async chat(
    req: RulePlaygroundChatRequest,
  ): Promise<RulePlaygroundChatResponse> {
    const ctx = req.context ?? DEFAULT_CTX;
    const { contextText } = await this.buildRuleContextString(req.scope);

    const sandbox = req.runSandbox
      ? await this.runSandbox(req.scope, req.message, ctx)
      : null;

    const allowedPhraseGroups = PHRASE_GROUP_META.map(
      (g) => `${g.key}: ${g.label}`,
    ).join('\n');

    if (!this.ai) {
      return RulePlaygroundChatResponseSchema.parse({
        reply: sandbox
          ? sandbox.findings.length > 0
            ? `Rule Engine thật phát hiện ${sandbox.findings.length} lỗi: ${sandbox.findings.map((f) => `[${f.ruleId}] ${f.message}`).join('; ')}.`
            : 'Rule Engine thật chạy xong: Đạt chuẩn (0 lỗi).'
          : 'Chưa cấu hình AI provider nên chỉ chạy được Rule Engine sandbox.',
        sandbox,
        proposals: [],
        model: null,
      });
    }

    try {
      const aiOut = await this.ai.call({
        task: 'rule_playground_chat',
        tier: 'lite',
        promptFile: 'rules/playground-chat.md',
        vars: {
          ruleContext: contextText,
          sandboxResult: sandbox
            ? JSON.stringify(sandbox)
            : 'Người dùng tắt chạy Rule Engine thật cho lượt nhắn này.',
          userContext: JSON.stringify(ctx),
          history:
            req.history.length > 0
              ? req.history
                  .slice(-10)
                  .map(
                    (m) =>
                      `${m.role === 'user' ? 'Người dùng' : 'Trợ lý'}: ${m.content}`,
                  )
                  .join('\n')
              : '(Hội thoại mới)',
          userMessage: req.message,
          allowedPhraseGroups,
        },
        schema: AiChatOutputSchema,
        temperature: 0.25,
        maxOutputTokens: 2000,
      });

      return RulePlaygroundChatResponseSchema.parse({
        reply: aiOut.reply,
        sandbox,
        proposals: sanitizeProposals(aiOut.proposals),
        model: 'ai-chain',
      });
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'AI tạm gián đoạn';
      const fallbackReply = sandbox
        ? sandbox.findings.length > 0
          ? `Đã chạy Rule Engine thật và phát hiện ${sandbox.findings.length} lỗi (xem thẻ kết quả ở trên). Lưu ý: Trợ lý AI tạm thời không phản hồi (${errMsg}).`
          : `Đã chạy Rule Engine thật: văn bản ĐẠT (0 lỗi). Lưu ý: Trợ lý AI tạm thời không phản hồi (${errMsg}).`
        : `Trợ lý AI tạm thời không phản hồi (${errMsg}). Bạn hãy thử lại hoặc bật "Chạy Rule Engine thật".`;
      return RulePlaygroundChatResponseSchema.parse({
        reply: fallbackReply,
        sandbox,
        proposals: [],
        model: null,
      });
    }
  }

  /** Auto Stress-Test: AI generates 5 realistic Hupuna cases -> runs ALL 5 through REAL Rule Engine -> grades accuracy. */
  async stressTest(
    req: RuleStressTestRequest,
  ): Promise<RuleStressTestResponse> {
    const ctx = req.context ?? DEFAULT_CTX;
    const { summary, contextText, rules } = await this.buildRuleContextString(
      req.scope,
    );

    // Quick probe to verify sandbox supports this rule
    const probe = await this.runSandbox(
      req.scope,
      'Hộp carton đóng hàng Hupuna.',
      ctx,
    );
    if (!probe.supported) {
      return RuleStressTestResponseSchema.parse({
        ruleSummary: summary,
        supported: false,
        matchedCount: 0,
        totalCount: 0,
        cases: [],
        analysis:
          probe.note ??
          'Rule này chưa hỗ trợ chạy Auto Stress-Test trên văn bản đơn lẻ.',
        proposals: [],
        model: null,
      });
    }

    if (!this.ai) {
      throw new BadRequestException(
        'Chưa cấu hình AI provider để tự động sinh test case.',
      );
    }

    const generated = await this.ai.call({
      task: 'rule_playground_stress_test',
      tier: 'lite',
      promptFile: 'rules/playground-stress-test.md',
      vars: {
        ruleContext: contextText,
        userContext: JSON.stringify(ctx),
      },
      schema: AiStressGenOutputSchema,
      temperature: 0.35,
      maxOutputTokens: 2500,
    });

    const cases: RuleStressTestCaseResult[] = [];
    const autoProposals: RulePlaygroundActionProposal[] = [];

    for (const tc of generated.cases.slice(0, 6)) {
      const res = await this.runSandbox(req.scope, tc.sampleText, ctx);
      const actual: 'fail' | 'pass' = res.findings.length > 0 ? 'fail' : 'pass';
      const matched = actual === tc.expected;
      cases.push({
        id: tc.id,
        label: tc.label,
        sampleText: tc.sampleText,
        expected: tc.expected,
        actual,
        matchedExpectation: matched,
        findings: res.findings,
      });

      // If a violation slipped through (missed) and AI tagged a missing phrase, propose a 1-click dictionary add!
      if (
        tc.expected === 'fail' &&
        actual === 'pass' &&
        tc.suggestedMissingPhrase?.trim() &&
        tc.suggestedPhraseGroup &&
        VALID_PHRASE_KEYS.has(tc.suggestedPhraseGroup) &&
        autoProposals.length < 2
      ) {
        const phrase = tc.suggestedMissingPhrase.trim();
        if (!autoProposals.some((p) => p.phrase === phrase)) {
          autoProposals.push({
            type: 'add_phrase',
            label: `Thêm "${phrase}" vào nhóm ${tc.suggestedPhraseGroup}`,
            reason: `Phát hiện lọt lưới khi Auto Stress-Test (${tc.label})`,
            phraseGroupKey: tc.suggestedPhraseGroup,
            phrase,
            ruleKey: null,
            enabled: null,
            level: null,
          });
        }
      }
    }

    const matchedCount = cases.filter((c) => c.matchedExpectation).length;
    const missed = cases.filter(
      (c) => c.expected === 'fail' && c.actual === 'pass',
    );
    const falsePos = cases.filter(
      (c) => c.expected === 'pass' && c.actual === 'fail',
    );

    const singleRule = rules.length === 1 ? rules[0] : null;
    let analysis: string;
    if (singleRule && !singleRule.enabled) {
      analysis = `Rule ${singleRule.id} hiện đang TẮT nên không chặn mẫu vi phạm nào. Bạn có thể bật lại rule nếu muốn kích hoạt kiểm soát.`;
      if (autoProposals.length === 0) {
        autoProposals.push({
          type: 'update_rule',
          label: `Bật lại rule ${singleRule.id}`,
          reason: `Bật lại rule ${singleRule.id} sau khi kiểm thử Auto Stress-Test`,
          phraseGroupKey: null,
          phrase: null,
          ruleKey: singleRule.key,
          enabled: true,
          level: null,
        });
      }
    } else if (matchedCount === cases.length && cases.length > 0) {
      analysis = `Tuyệt vời! Rule hoạt động chính xác ${matchedCount}/${cases.length} mẫu (bắt đúng tất cả mẫu vi phạm và không bắt nhầm mẫu hợp lệ).`;
    } else {
      const notes: string[] = [
        `Đạt ${matchedCount}/${cases.length} test case khớp kỳ vọng.`,
      ];
      if (missed.length > 0) {
        notes.push(
          `Phát hiện ${missed.length} mẫu vi phạm bị lọt lưới (${missed.map((m) => m.label).join('; ')}).`,
        );
      }
      if (falsePos.length > 0) {
        notes.push(
          `Cảnh báo ${falsePos.length} mẫu hợp lệ bị bắt nhầm (${falsePos.map((m) => m.label).join('; ')}) — nên cân nhắc nới lỏng mức hoặc rà soát từ điển.`,
        );
      }
      analysis = notes.join(' ');
    }

    return RuleStressTestResponseSchema.parse({
      ruleSummary: summary,
      supported: true,
      matchedCount,
      totalCount: cases.length,
      cases,
      analysis,
      proposals: autoProposals,
      model: 'ai-chain',
    });
  }
}

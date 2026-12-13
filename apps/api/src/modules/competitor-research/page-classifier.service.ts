import { Injectable } from '@nestjs/common';
import {
  IntentSchema,
  PageKindSchema,
  type Editable,
  type Intent,
  type PageKind,
} from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { CompetitorRepo } from './competitor.repo';
import {
  classifyPageByRules,
  type PageClassificationResult,
} from './page-classifier';
import { classifyRules } from './rules/classify.rules';

const PROMPT_FILE = 'competitor-research/classify-pages.md';
const ruleCfg = loadRuleConfig();

const AiClassifySchema = z.object({
  items: z.array(
    z.object({
      pageId: z.number().int().positive(),
      kind: PageKindSchema,
      intent: IntentSchema.nullable(),
      confidence: z.number().min(0).max(1),
      reason: z.string().min(1),
    }),
  ),
});

function makeEditable<T>(ai: T, aiReason: string): Editable<T> {
  return {
    ai,
    aiReason,
    edited: null,
    editedBy: null,
    editedAt: null,
  };
}

@Injectable()
export class PageClassifierService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
  ) {}

  async classifyRun(runId: number, useAiForAmbiguous = true): Promise<number> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);

    const pages = await this.repo.pages(runId);
    if (pages.length === 0) return 0;

    const allSections = await this.repo.sections(runId);
    const sectionsByPage = new Map<number, string[]>();
    for (const s of allSections) {
      const list = sectionsByPage.get(s.pageId) ?? [];
      list.push(s.text);
      sectionsByPage.set(s.pageId, list);
    }

    const existingByPage = new Map(
      (await this.repo.classifications(runId)).map((c) => [c.pageId, c]),
    );

    const results = new Map<number, PageClassificationResult>();
    const ambiguousPages: {
      pageId: number;
      url: string;
      title: string | null;
      h1: string | null;
      headings: string[];
      excerpt: string | null;
      ruleKind: PageKind;
    }[] = [];

    for (const page of pages) {
      const headings = sectionsByPage.get(page.id) ?? [];
      const classified = classifyPageByRules({
        url: page.url,
        domain: page.domain,
        title: page.title,
        metaDescription: page.metaDescription,
        snippet: page.snippet,
        h1: page.h1,
        headings,
        contentExcerpt: page.contentExcerpt ?? null,
        schemaTypes: page.schemaTypes ?? [],
        wordCount: page.wordCount,
        seedKeyword:
          run.researchMode === 'domain'
            ? (run.secondaryKeywords[0] ?? '')
            : run.focusKeyword,
      });
      results.set(page.id, classified);
      if (
        classified.ambiguous &&
        !page.crawlError &&
        Boolean(page.fetchedAt || page.title || page.snippet) &&
        ambiguousPages.length < 25
      ) {
        ambiguousPages.push({
          pageId: page.id,
          url: page.url,
          title: page.title,
          h1: page.h1,
          headings: headings.slice(0, 8),
          excerpt:
            (page.contentExcerpt ?? page.snippet ?? '').slice(0, 400) || null,
          ruleKind: classified.kind,
        });
      }
    }

    if (useAiForAmbiguous && ambiguousPages.length > 0) {
      try {
        const aiOut = await this.ai.call({
          task: 'competitor_classify_pages',
          tier: 'lite',
          promptFile: PROMPT_FILE,
          vars: {
            seed:
              run.researchMode === 'domain'
                ? (run.secondaryKeywords[0] ?? '')
                : run.focusKeyword,
            pages: JSON.stringify(ambiguousPages),
          },
          schema: AiClassifySchema,
          temperature: 0.1,
          maxOutputTokens: 2000,
        });
        const inputPageIds = ambiguousPages.map((p) => p.pageId);
        const ruleCheck = await runRules(
          classifyRules,
          { inputPageIds, items: aiOut.items },
          ruleCfg,
        );
        const rejectedIds = new Set(
          ruleCheck.findings
            .filter((f) => f.level === 'H' || f.level === 'B')
            .map((f) => Number(f.quote)),
        );
        const validIds = new Set(inputPageIds);
        for (const item of aiOut.items) {
          if (!validIds.has(item.pageId) || rejectedIds.has(item.pageId))
            continue;
          const prev = results.get(item.pageId);
          if (!prev) continue;
          results.set(item.pageId, {
            kind: item.kind,
            kindReason: item.reason,
            intent: item.intent,
            intentReason: item.reason,
            confidence: Number(item.confidence.toFixed(2)),
            method: 'ai',
            signals: [...prev.signals, 'ai-disambiguated'],
            ambiguous: item.confidence < 0.7,
          });
        }
      } catch (error) {
        const msg =
          error instanceof Error ? error.message : 'AI phân loại trang lỗi';
        await this.repo.addNote(
          runId,
          `Phân loại AI cho ${ambiguousPages.length} trang mập mờ không chạy được (giữ kết quả rule-based): ${msg}`,
        );
      }
    }

    for (const [pageId, r] of results.entries()) {
      const existing = existingByPage.get(pageId);
      const kindField: Editable<PageKind> = existing
        ? { ...existing.kind, ai: r.kind, aiReason: r.kindReason }
        : makeEditable(r.kind, r.kindReason);
      const intentField: Editable<Intent | null> = existing
        ? { ...existing.intent, ai: r.intent, aiReason: r.intentReason }
        : makeEditable(r.intent, r.intentReason);

      await this.repo.upsertClassification({
        runId,
        pageId,
        kind: kindField,
        intent: intentField,
        confidence: r.confidence,
        method: r.method,
        signals: r.signals,
        ambiguous: r.ambiguous,
      });
    }

    return results.size;
  }
}

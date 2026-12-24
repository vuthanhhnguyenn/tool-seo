import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  SemanticKeywordCategorySchema,
  SemanticKeywordPackSchema,
  type SemanticKeywordItem,
  type SemanticKeywordPack,
  type UpdateSemanticKeywords,
} from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { AiCallService } from '../../core/llm/ai-call.service';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { CompetitorRepo } from './competitor.repo';
import { extractLsiFromPages, normalizeLsiKey } from './lsi-extractor';
import { resolveRunTopicKeyword } from './run-topic';

const PROMPT_FILE = 'competitor-research/semantic-keywords.md';

const LlmSemanticSchema = z.object({
  items: z
    .array(
      z.object({
        term: z.string().trim().min(2).max(120),
        category: SemanticKeywordCategorySchema,
        reason: z.string().trim().min(5).max(240),
      }),
    )
    .min(1)
    .max(24),
  /** AI rà từng cụm LSI do code rút: giữ hay bỏ (tên công ty, từ chung chung, lạc đề). */
  lsiReview: z
    .array(
      z.object({
        term: z.string().trim().min(1).max(120),
        keep: z.boolean(),
        reason: z.string().trim().max(240).optional(),
      }),
    )
    .max(40)
    .default([]),
});

@Injectable()
export class SemanticKeywordsService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
    private readonly catalog: CatalogService,
    @Optional() private readonly knowledge: WriterKnowledge | null = null,
  ) {}

  async getOrExtractLsi(runId: number): Promise<SemanticKeywordPack | null> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const existing = await this.repo.semanticKeywords(runId);
    if (existing) return SemanticKeywordPackSchema.parse(existing);
    const pages = await this.repo.pages(runId);
    if (pages.length === 0) return null;
    return this.extractLsi(runId);
  }

  /** Trích xuất LSI miễn phí từ các trang đối thủ đã crawl, giữ nguyên các mục AI/thủ công và trạng thái đã chọn. */
  async extractLsi(runId: number): Promise<SemanticKeywordPack> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const [pages, sections, existing] = await Promise.all([
      this.repo.pages(runId),
      this.repo.sections(runId),
      this.repo.semanticKeywords(runId),
    ]);

    const headingsByPage = new Map<number, string[]>();
    for (const s of sections) {
      const list = headingsByPage.get(s.pageId) ?? [];
      list.push(s.text);
      headingsByPage.set(s.pageId, list);
    }

    const topicSeed = resolveRunTopicKeyword(run);
    const lsiItems = extractLsiFromPages(
      topicSeed,
      pages
        .filter((p) => !p.crawlError)
        .map((p) => ({
          url: p.url,
          title: p.title,
          h1: p.h1,
          metaDescription: p.metaDescription,
          contentExcerpt: p.contentExcerpt,
          headings: headingsByPage.get(p.id) ?? [],
        })),
    );

    const prevByKey = new Map(
      (existing?.items ?? []).map((item) => [item.normalizedKey, item]),
    );
    const keptNonRule = (existing?.items ?? []).filter(
      (i) => i.source !== 'rule',
    );
    const mergedLsi = lsiItems.map((item) => {
      const prev = prevByKey.get(item.normalizedKey);
      return prev ? { ...item, selected: prev.selected } : item;
    });

    const seen = new Set(mergedLsi.map((i) => i.normalizedKey));
    const combined: SemanticKeywordItem[] = [
      ...mergedLsi,
      ...keptNonRule.filter((i) => !seen.has(i.normalizedKey)),
    ];

    const saved = await this.repo.saveSemanticKeywords({
      runId,
      items: combined,
      model: existing?.model ?? null,
    });
    return SemanticKeywordPackSchema.parse(saved);
  }

  /** Trích xuất LSI + gọi 1 lượt AI nhẹ để bổ sung Semantic / Entity keywords theo ngữ cảnh Hupuna. */
  async generateSemantic(runId: number): Promise<SemanticKeywordPack> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const lsiPack = await this.extractLsi(runId);
    const lsiItems = lsiPack.items.filter((i) => i.kind === 'lsi');
    const manualItems = lsiPack.items.filter((i) => i.source === 'manual');

    const comparison = await this.repo.comparison(runId);
    const topics =
      comparison &&
      Array.isArray((comparison.result as { topics?: unknown }).topics)
        ? (
            comparison.result as {
              topics: { topic: string; pageCount: number }[];
            }
          ).topics
            .slice(0, 20)
            .map((t) => `${t.topic} (${t.pageCount} trang)`)
        : [];

    const company = this.catalog.company();
    const catalogContext = JSON.stringify({
      brand: company.brand || 'Hupuna',
      productGroups: this.catalog
        .groups()
        .slice(0, 25)
        .map((g) => g.name),
      sampleProducts: this.catalog
        .products()
        .slice(0, 40)
        .map((p) => p.name),
    });

    const topicSeed = resolveRunTopicKeyword(run);
    const aiOut = await this.ai.call({
      task: 'competitor_semantic_keywords',
      tier: 'plan',
      promptFile: PROMPT_FILE,
      vars: {
        seed: topicSeed || run.focusKeyword,
        catalog: catalogContext,
        productNote: (await this.knowledge?.note(topicSeed)) || '(không có)',
        lsiTerms: JSON.stringify(lsiItems.map((i) => i.term)),
        topics: JSON.stringify(topics),
      },
      schema: LlmSemanticSchema,
      temperature: 0.25,
      maxOutputTokens: 3000,
    });

    const dropped = new Set(
      (aiOut.lsiReview ?? [])
        .filter((r) => !r.keep)
        .map((r) => normalizeLsiKey(r.term)),
    );
    const keptLsi = lsiItems.filter((i) => !dropped.has(i.normalizedKey));
    const totalPages = lsiItems[0]?.totalPages ?? 0;
    const seen = new Set<string>([
      normalizeLsiKey(topicSeed || run.focusKeyword),
      ...lsiItems.map((i) => i.normalizedKey),
      ...manualItems.map((i) => i.normalizedKey),
    ]);
    const aiSemantic: SemanticKeywordItem[] = [];
    for (const raw of aiOut.items) {
      const key = normalizeLsiKey(raw.term);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      aiSemantic.push({
        id: `sem-${aiSemantic.length + 1}-${key.replace(/\s+/g, '-')}`.slice(
          0,
          64,
        ),
        term: raw.term.trim(),
        normalizedKey: key,
        kind: 'semantic',
        category: raw.category,
        pageCount: 0,
        totalPages,
        selected: true,
        source: 'ai',
        reason: raw.reason.trim(),
        sampleUrls: [],
      });
    }

    const saved = await this.repo.saveSemanticKeywords({
      runId,
      items: [...keptLsi, ...aiSemantic, ...manualItems],
      model: 'ai-lite',
    });
    return SemanticKeywordPackSchema.parse(saved);
  }

  async update(
    runId: number,
    input: UpdateSemanticKeywords,
  ): Promise<SemanticKeywordPack> {
    const existing = await this.getOrExtractLsi(runId);
    let items: SemanticKeywordItem[] = existing?.items ?? [];

    if (input.removeIds && input.removeIds.length > 0) {
      const removeSet = new Set(input.removeIds);
      items = items.filter((i) => !removeSet.has(i.id));
    }

    if (input.selectedIds) {
      const selectedSet = new Set(input.selectedIds);
      items = items.map((i) => ({ ...i, selected: selectedSet.has(i.id) }));
    }

    if (input.addManual && input.addManual.length > 0) {
      const seen = new Set(items.map((i) => i.normalizedKey));
      for (const m of input.addManual) {
        const key = normalizeLsiKey(m.term);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        items.push({
          id: `manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          term: m.term.trim(),
          normalizedKey: key,
          kind: m.kind,
          category: m.category,
          pageCount: 0,
          totalPages: 0,
          selected: true,
          source: 'manual',
          reason: 'Thêm thủ công',
          sampleUrls: [],
        });
      }
    }

    const saved = await this.repo.saveSemanticKeywords({
      runId,
      items,
      model: existing?.model ?? null,
    });
    return SemanticKeywordPackSchema.parse(saved);
  }
}

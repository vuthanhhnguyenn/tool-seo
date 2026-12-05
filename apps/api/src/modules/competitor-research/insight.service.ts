import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { desc, eq } from 'drizzle-orm';
import {
  CompetitorInsightSchema,
  type CompetitorInsightDto,
} from '@seo/shared';
import { AiCallService } from '../../core/llm/ai-call.service';
import { aiCalls } from '../../core/db/schema';
import { DB, type Db } from '../../core/db/db.module';
import { CompetitorRepo } from './competitor.repo';
import { ComparisonService } from './comparison.service';

const PROMPT_FILE = 'competitor-research/insights.md';

@Injectable()
export class InsightService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
    private readonly comparison: ComparisonService,
    @Inject(DB) private readonly db: Db,
  ) {}

  async generate(runId: number): Promise<CompetitorInsightDto> {
    const run = this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const comparison = this.comparison.get(runId);
    const pages = this.repo.comparisonPages(runId).map((page) => ({
      url: page.url,
      title: page.title,
      metaDescription: page.metaDescription,
      h1: page.h1,
      pageType: page.pageType,
      headings: page.sections.map((section) => ({
        tag: section.tag,
        text: section.text,
      })),
    }));
    const allowedUrls = new Set([
      ...pages.map((page) => page.url),
      ...comparison.topics.flatMap((topic) => topic.sourceUrls),
      ...comparison.contentGaps.flatMap((gap) => gap.sourceUrls),
    ]);

    const promptPath = resolve(__dirname, '../../../prompts', PROMPT_FILE);
    const promptVersion = createHash('sha256')
      .update(readFileSync(promptPath, 'utf8'))
      .digest('hex')
      .slice(0, 12);

    const insight = await this.ai.call({
      task: 'competitor_insights',
      tier: 'lite',
      promptFile: PROMPT_FILE,
      vars: {
        comparison: JSON.stringify(comparison),
        pages: JSON.stringify(pages),
      },
      schema: CompetitorInsightSchema,
      temperature: 0.1,
      maxOutputTokens: 4000,
    });

    const prohibited = [
      'organic traffic',
      'backlink',
      'keyword difficulty',
      'search volume',
      'ranking',
      'xếp hạng',
      'lượt tìm',
    ];
    const text = JSON.stringify(insight).toLowerCase();
    if (prohibited.some((term) => text.includes(term)))
      throw new Error('AI insight chứa metric SEO không có trong dữ liệu');

    const validated = CompetitorInsightSchema.parse({
      ...insight,
      evidenceUrls: insight.evidenceUrls.filter((url) => allowedUrls.has(url)),
      priorities: insight.priorities.map((priority) => ({
        ...priority,
        evidenceUrls: priority.evidenceUrls.filter((url) =>
          allowedUrls.has(url),
        ),
      })),
    });

    const latestCall = this.db
      .select()
      .from(aiCalls)
      .where(eq(aiCalls.task, 'competitor_insights'))
      .orderBy(desc(aiCalls.createdAt))
      .limit(1)
      .get();
    const model = latestCall?.model ?? 'provider-chain';

    this.repo.saveInsight({
      runId,
      ai: validated,
      aiReason:
        'AI phân tích heading/topic từ crawl; không có metric SEO bên ngoài.',
      promptVersion,
      model,
    });
    const current = this.repo.run(runId);
    if (current?.status !== 'partial') this.repo.setStatus(runId, 'done');
    return this.get(runId);
  }

  get(runId: number): CompetitorInsightDto {
    const run = this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const row = this.repo.insight(runId);
    if (!row) throw new NotFoundException(`Chưa có AI insight ${runId}`);
    return {
      id: row.id,
      runId: row.runId,
      ai: CompetitorInsightSchema.parse(row.ai),
      aiReason: row.aiReason,
      edited: row.edited ? CompetitorInsightSchema.parse(row.edited) : null,
      editedBy: row.editedBy,
      editedAt: row.editedAt,
      promptVersion: row.promptVersion,
      model: row.model,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}

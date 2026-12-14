import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  CompetitorInsightSchema,
  type CompetitorInsightDto,
} from '@seo/shared';
import type { Db } from 'mongodb';
import { AiCallService } from '../../core/llm/ai-call.service';
import { CORE, type AiCallDoc } from '../../core/db/collections';
import { MONGO } from '../../core/db/mongo.module';
import { CompetitorRepo } from './competitor.repo';
import { ComparisonService } from './comparison.service';

const PROMPT_FILE = 'competitor-research/insights.md';

@Injectable()
export class InsightService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly ai: AiCallService,
    private readonly comparison: ComparisonService,
    @Inject(MONGO) private readonly db: Db,
  ) {}

  async generate(runId: number): Promise<CompetitorInsightDto> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const comparison = await this.comparison.get(runId);
    const pages = (await this.repo.comparisonPages(runId)).map((page) => ({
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
    const allowedUrls = new Set(pages.map((page) => page.url));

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

    const readablePageCount = allowedUrls.size;
    const finalInsight =
      readablePageCount < 3
        ? CompetitorInsightSchema.parse({
            ...validated,
            summary:
              `Độ tin cậy thấp: chỉ đọc được ${readablePageCount} trang đối thủ. ` +
              validated.summary,
          })
        : validated;

    const latestCall = await this.db
      .collection<AiCallDoc>(CORE.aiCalls)
      .find({ task: 'competitor_insights' })
      .sort({ createdAt: -1, _id: -1 })
      .limit(1)
      .next();
    const model = latestCall?.model ?? 'provider-chain';

    await this.repo.saveInsight({
      runId,
      ai: finalInsight,
      aiReason:
        'AI phân tích heading/topic từ crawl; không có metric SEO bên ngoài.',
      promptVersion,
      model,
    });
    const current = await this.repo.run(runId);
    if (current?.status !== 'partial') await this.repo.setStatus(runId, 'done');
    return this.get(runId);
  }

  async get(runId: number): Promise<CompetitorInsightDto> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const row = await this.repo.insight(runId);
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

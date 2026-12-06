import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  CompetitorComparisonSchema,
  type CompetitorComparison,
  type CompetitorTopic,
} from '@seo/shared';
import type { Db } from 'mongodb';
import {
  CORE,
  type ProductDoc,
  type SitePostDoc,
} from '../../core/db/collections';
import { MONGO } from '../../core/db/mongo.module';
import { CompetitorRepo } from './competitor.repo';

const STOPWORDS = new Set([
  'la',
  'va',
  'voi',
  'cua',
  'cho',
  'cac',
  'mot',
  'nhung',
  'duoc',
  'tai',
  've',
  'ban',
  'hay',
  'can',
  'nen',
  'khi',
  'thi',
  'như',
  'để',
  'de',
  'the',
  'how',
  'what',
  'why',
  'guide',
  'top',
  'best',
]);

export function normalizeTopic(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word && !STOPWORDS.has(word) && word.length > 1)
    .slice(0, 12)
    .join(' ')
    .trim();
}

export function extractTopicsFromHeadings(headings: string[]): string[] {
  return [
    ...new Set(
      headings.flatMap((heading) =>
        heading
          .split(/[.!?;|]|[-–—]/)
          .map(normalizeTopic)
          .filter((topic) => topic.length >= 4),
      ),
    ),
  ];
}

@Injectable()
export class ComparisonService {
  constructor(
    private readonly repo: CompetitorRepo,
    @Inject(MONGO) private readonly db: Db,
  ) {}

  async compare(runId: number): Promise<CompetitorComparison> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);

    const pages = await this.repo.comparisonPages(runId);
    const grouped = new Map<
      string,
      { display: string; urls: Set<string>; sourceTitles: Set<string> }
    >();

    for (const page of pages) {
      const pageTopics = new Set<string>();
      const headings = [
        page.title,
        page.h1,
        ...page.sections.map((section) => section.text),
      ].filter((value): value is string => Boolean(value));
      for (const heading of headings) {
        for (const topic of extractTopicsFromHeadings([heading])) {
          pageTopics.add(topic);
        }
      }
      for (const normalized of pageTopics) {
        const display =
          headings
            .find((heading) => normalizeTopic(heading) === normalized)
            ?.trim() ?? normalized;
        const item = grouped.get(normalized) ?? {
          display,
          urls: new Set<string>(),
          sourceTitles: new Set<string>(),
        };
        item.urls.add(page.url);
        item.sourceTitles.add(page.title ?? page.url);
        grouped.set(normalized, item);
      }
    }

    const topics: CompetitorTopic[] = [...grouped.entries()]
      .map(([normalizedTopic, item]) => ({
        topic: item.display,
        normalizedTopic,
        pageCount: item.urls.size,
        sourceUrls: [...item.urls],
      }))
      .filter((topic) => topic.pageCount >= 1)
      .sort(
        (a, b) =>
          b.pageCount - a.pageCount ||
          b.normalizedTopic.length - a.normalizedTopic.length ||
          a.normalizedTopic.localeCompare(b.normalizedTopic),
      );

    const posts = await this.db
      .collection<SitePostDoc>(CORE.sitePosts)
      .find()
      .toArray();
    const catalog = await this.db
      .collection<ProductDoc>(CORE.products)
      .find()
      .toArray();
    const companyRows = [
      ...posts.map((row) => ({
        title: row.title,
        url: row.url,
        type: 'site_post',
      })),
      ...catalog.map((row) => ({
        title: row.name,
        url: row.url,
        type: 'product',
      })),
    ];

    let companyCoverageStatus: 'available' | 'unavailable';
    let companyCoverage: CompetitorComparison['companyCoverage'];
    let contentGaps: CompetitorComparison['contentGaps'];

    if (companyRows.length === 0) {
      companyCoverageStatus = 'unavailable';
      companyCoverage = [];
      contentGaps = [];
    } else {
      companyCoverageStatus = 'available';
      companyCoverage = topics.map((topic) => {
        const matches = companyRows.filter((row) => {
          const companyText = normalizeTopic(row.title);
          return (
            companyText.length > 0 &&
            (companyText.includes(topic.normalizedTopic) ||
              topic.normalizedTopic.includes(companyText))
          );
        });
        return {
          topic: topic.topic,
          covered: matches.length > 0,
          sourceUrls: [...new Set(matches.map((row) => row.url))],
        };
      });
      contentGaps = topics
        .filter((topic) =>
          companyCoverage.every(
            (coverage) => coverage.topic !== topic.topic || !coverage.covered,
          ),
        )
        .map((topic) => ({
          topic: topic.topic,
          sourceUrls: topic.sourceUrls,
          reason:
            'Không tìm thấy tiêu đề/bài/trang sản phẩm công ty khớp topic này.',
        }));
    }

    const result = CompetitorComparisonSchema.parse({
      runId,
      method: 'rule-based',
      topics,
      companyCoverageStatus,
      companyCoverage,
      contentGaps,
      noSeoMetricsClaimed: true,
      computedAt: new Date().toISOString(),
    });

    await this.repo.saveComparison(runId, result);
    return result;
  }

  async get(runId: number): Promise<CompetitorComparison> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const existing = await this.repo.comparison(runId);
    if (existing) return CompetitorComparisonSchema.parse(existing.result);
    return this.compare(runId);
  }
}

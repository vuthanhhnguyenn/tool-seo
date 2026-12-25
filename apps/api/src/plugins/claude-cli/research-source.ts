import { Injectable } from '@nestjs/common';
import {
  effective,
  type ClaudeSource,
  type ClaudeSourceItem,
  type ClaudeSourceTopic,
  type CompetitorReading,
  type CompetitorReportDetail,
} from '@seo/shared';
import { CompetitorService } from '../../modules/competitor-research/competitor.service';
import { ResearchService } from '../../modules/keyword-research/research.service';

const LISTED = 30;
const MAX_TOPICS = 40;
const MAX_KEYWORDS = 60;
const MAX_PAGES = 10;
const MAX_HEADINGS = 40;
const MAX_FACTS = 40;
const MAX_CHARS = 40_000;

export type SourceData = {
  label: string;
  groupId: number | null;
  topics: ClaudeSourceTopic[];
  /** What Claude reads; only the topic of `keyword` when it belongs to one. */
  text: (keyword?: string) => string;
};

const same = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** Reads the saved runs of keyword and competitor research. It never starts a run or changes one. */
@Injectable()
export class ResearchSource {
  constructor(
    private readonly research: ResearchService,
    private readonly competitors: CompetitorService,
  ) {}

  async list(): Promise<ClaudeSourceItem[]> {
    const [keywords, competitors] = await Promise.all([
      this.research.finishedRuns(LISTED),
      this.competitors.runsPage(LISTED, 0),
    ]);
    return [
      ...keywords.map((run) => ({
        type: 'keywords' as const,
        id: run.id,
        label: run.seeds.join(', '),
        createdAt: run.createdAt,
      })),
      ...competitors.items
        .filter((run) => run.status === 'done')
        .map((run) => ({
          type: 'competitors' as const,
          id: run.id,
          label: run.focusKeyword,
          createdAt: run.createdAt,
        })),
    ];
  }

  load(source: ClaudeSource): Promise<SourceData> {
    return source.type === 'keywords'
      ? this.keywordRun(source.id)
      : this.competitorRun(source.id);
  }

  private async keywordRun(id: number): Promise<SourceData> {
    const { run, keywords, clusters } = await this.research.detail(id);
    const kept = keywords.filter((k) => effective(k.status) !== 'drop');
    const topics = clusters.slice(0, MAX_TOPICS).map((cluster) => {
      const head = effective(cluster.headKeywordId);
      const name = effective(cluster.name);
      const members = kept.filter((k) => effective(k.clusterId) === cluster.id);
      const topic: ClaudeSourceTopic = {
        name,
        keyword: keywords.find((k) => k.id === head)?.text ?? name,
        secondary: members.filter((k) => k.id !== head).map((k) => k.text),
        intent: effective(cluster.intent),
      };
      const lines = members
        .slice(0, MAX_KEYWORDS)
        .map((k) => `  - ${k.text}${volume(k.volume)}`);
      return {
        topic,
        text: [
          `Cụm: ${name}`,
          `  Từ khóa chính: ${topic.keyword}`,
          `  Ý định tìm kiếm: ${topic.intent ?? 'chưa rõ'}`,
          cluster.reason && `  Lý do gom cụm: ${cluster.reason}`,
          cluster.ownPosition &&
            `  Hupuna đang đứng hạng: ${cluster.ownPosition}`,
          ...lines,
        ]
          .filter(Boolean)
          .join('\n'),
      };
    });
    const loose = kept
      .filter((k) => effective(k.clusterId) === null)
      .slice(0, MAX_KEYWORDS)
      .map((k) => `- ${k.text}${volume(k.volume)}`);
    const groups = new Set(
      kept.map((k) => effective(k.groupId)).filter((g) => g !== null),
    );
    return {
      label: run.seeds.join(', '),
      groupId: groups.size === 1 ? [...groups][0] : run.groupId,
      topics: topics.map((t) => t.topic),
      text: (keyword) => {
        const own = topics.filter(
          ({ topic }) =>
            keyword !== undefined &&
            [topic.keyword, ...topic.secondary].some((k) => same(k, keyword)),
        );
        return cut(
          [
            `Lượt nghiên cứu từ khóa: ${run.seeds.join(', ')} (${run.createdAt.slice(0, 10)})`,
            ...(own.length ? own : topics).map((t) => t.text),
            !own.length &&
              loose.length > 0 &&
              `Từ chưa vào cụm nào:\n${loose.join('\n')}`,
          ]
            .filter(Boolean)
            .join('\n\n'),
        );
      },
    };
  }

  private async competitorRun(id: number): Promise<SourceData> {
    const [report, reading] = await Promise.all([
      this.competitors.reportDetail(id),
      this.competitors.reading(id),
    ]);
    const { run } = report;
    const text = cut(
      [readingText(reading), competitorText(report)]
        .filter(Boolean)
        .join('\n\n'),
    );
    return {
      label: run.focusKeyword,
      groupId: null,
      topics: [
        {
          name: run.clusterName,
          keyword: run.focusKeyword,
          secondary: run.secondaryKeywords,
          intent: run.intent,
        },
      ],
      text: () => text,
    };
  }
}

const volume = (value: number | null) =>
  value === null ? '' : ` (${value} lượt tìm/tháng)`;

const cut = (text: string) =>
  text.length > MAX_CHARS
    ? `${text.slice(0, MAX_CHARS)}\n(Dữ liệu dài, phần sau đã lược bớt.)`
    : text;

/** The pages read in full, summed up. First, so a long run never cuts it off. */
function readingText(reading: CompetitorReading | null): string {
  const found = reading?.synthesis;
  if (!reading || !found) return '';
  const list = (title: string, lines: string[]) =>
    lines.length > 0 && `${title}:\n${lines.map((l) => `- ${l}`).join('\n')}`;
  return [
    'Đã đọc hết các bài đứng top và nguồn nước ngoài. Đây là tài liệu nền, không phải bằng chứng cho điều nói về Hupuna.',
    `Người tìm từ khóa này cần: ${found.searchNeed}`,
    list(
      'Ý phải có',
      found.mustHave.map((t) => `${t.topic}: ${t.detail}`),
    ),
    list(
      'Ý giúp bài hơn các bài đang đứng top',
      found.opportunities.map((t) => `${t.topic}: ${t.detail}`),
    ),
    list(
      'Điểm mới các bài tiếng Việt chưa nói',
      (found.updates ?? []).map((t) => `${t.topic}: ${t.detail}`),
    ),
    list(
      'Thông số và định nghĩa đọc được',
      reading.sources
        .flatMap((s) => s.facts.map((f) => `${f.text} (${s.domain})`))
        .slice(0, MAX_FACTS),
    ),
    list('Câu người đọc hay hỏi', found.questions),
    list('Điều cần chốt ở kết luận', found.conclusion),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The pages that rank come first; pages found by crawling a domain are often off topic. */
function competitorText(report: CompetitorReportDetail): string {
  const { run, serpResults, pages, sections, insight } = report;
  const read = pages
    .filter((p) => !p.crawlError && p.httpStatus === 200)
    .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
    .slice(0, MAX_PAGES);
  const analysis = insight?.edited ?? insight?.ai;
  return [
    `Lượt nghiên cứu đối thủ: ${run.focusKeyword} (${run.createdAt.slice(0, 10)})`,
    run.secondaryKeywords.length > 0 &&
      `Từ khóa phụ: ${run.secondaryKeywords.join(', ')}`,
    serpResults.length > 0 &&
      `Kết quả Google lúc nghiên cứu:\n${serpResults
        .slice(0, 10)
        .map((r) => `${r.position}. ${r.title} (${r.domain})`)
        .join('\n')}`,
    ...read.map((page) =>
      [
        `Trang ${page.domain}: ${page.title ?? page.url}`,
        `  ${page.url}`,
        `  ${page.position ? `Hạng ${page.position}` : 'Không rõ hạng'}, ${page.wordCount ?? 'không rõ số'} từ`,
        ...sections
          .filter((s) => s.pageId === page.id)
          .sort((a, b) => a.position - b.position)
          .slice(0, MAX_HEADINGS)
          .map((s) => `  ${s.tag.toUpperCase()}: ${s.text}`),
      ].join('\n'),
    ),
    read.length === 0 && 'Không đọc được trang đối thủ nào trong lượt này.',
    analysis &&
      `Phân tích đã có trong tool:\n${[
        `Chủ đề bắt buộc: ${analysis.mandatoryTopics.join('; ')}`,
        `Chủ đề còn thiếu: ${analysis.missingTopics.join('; ')}`,
        `Cơ hội: ${analysis.opportunities.join('; ')}`,
      ].join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

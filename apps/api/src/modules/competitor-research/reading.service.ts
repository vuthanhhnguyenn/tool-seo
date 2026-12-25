import { Injectable, NotFoundException, Optional } from '@nestjs/common';
import {
  ReadingPageKindSchema,
  type CompetitorReading,
  type ReadingSource,
  type ReadingSynthesis,
} from '@seo/shared';
import { z } from 'zod';
import { AiCallService } from '../../core/llm/ai-call.service';
import { mapLimit, sharedLimit } from '../../core/search/pool';
import { SerpService } from '../../core/search/serp.service';
import { normalizeUrl } from '../../core/search/url';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { CompetitorRepo } from './competitor.repo';
import { PageFetcherService } from './page-fetcher.service';
import {
  groundedUpdates,
  isAuthoritative,
  pickForeign,
  plainSynthesis,
  verifiedFacts,
} from './reading';
import { resolveRunTopicKeyword } from './run-topic';
import { isReadablePage, topPageUrls } from './sitemap-explorer.service';

const PROMPTS = 'competitor-research/';
/** Searches are paid, so foreign sources get three and Vietnamese ones only when the first page is thin. */
const FOREIGN_SEARCHES = 3;
const RELATED_SEARCHES = 2;
const MAX_VN_PAGES = 12;
const MAX_FOREIGN_PAGES = 8;
/** Fewer full articles than this and the keyword is still open in Vietnamese. */
const THIN_VN_PAGES = 4;
const MIN_ARTICLE_WORDS = 300;
const PAGES_PER_CALL = 2;
/** The bar is measured against this until more pages are known, so it never runs ahead and back. */
const EXPECTED_PAGES = 16;
const AI_CONCURRENT = 6;
const FETCH_CONCURRENT = 6;
const AI_TIMEOUT_MS = 120_000;
/** The summary reads every note at once, so slow models need longer. */
const SYNTHESIS_TIMEOUT_MS = 240_000;

const QueriesSchema = z.object({
  related: z.array(z.string().trim().min(2).max(100)).max(8),
  foreign: z.array(z.string().trim().min(2).max(100)).max(4),
});

const NotesSchema = z.object({
  pages: z.array(
    z.object({
      page: z.number().int(),
      relevant: z.boolean(),
      kind: ReadingPageKindSchema,
      points: z.array(z.string()),
      facts: z.array(z.object({ text: z.string(), quote: z.string() })),
      questions: z.array(z.string()),
      missing: z.string(),
    }),
  ),
});

const LlmTopicSchema = z.object({
  topic: z.string().trim().min(2),
  detail: z.string().trim().min(2),
  pages: z.array(z.number().int()),
});
const SynthesisSchema = z.object({
  searchNeed: z.string().trim().min(2),
  mustHave: z.array(LlmTopicSchema).min(1),
  opportunities: z.array(LlmTopicSchema),
  updates: z.array(LlmTopicSchema),
  questions: z.array(z.string()),
  terms: z.array(z.string()),
  conclusion: z.array(z.string()),
});

type Page = ReadingSource & { text: string };
type Found = {
  url: string;
  title: string | null;
  query: string;
  position: number | null;
  origin: ReadingSource['origin'];
};

const withoutText = (page: Page): ReadingSource => {
  const { text, ...source } = page;
  void text;
  return source;
};

const chunk = <T>(items: T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, i) =>
    items.slice(i * size, (i + 1) * size),
  );

const domainOf = (url: string) =>
  new URL(url).hostname.toLowerCase().replace(/^www\./, '');

/** Reads every page that ranks for the keyword in full, then foreign pages, and says what the article needs. */
@Injectable()
export class ReadingService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly fetcher: PageFetcherService,
    private readonly serp: SerpService,
    private readonly ai: AiCallService,
    @Optional() private readonly knowledge: WriterKnowledge | null = null,
  ) {}

  async read(
    runId: number,
    onProgress: (percent: number, label: string) => unknown = () => undefined,
  ): Promise<CompetitorReading> {
    const run = await this.repo.run(runId);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${runId}`);
    const keyword = resolveRunTopicKeyword(run);
    const productNote =
      (await this.knowledge?.note(keyword).catch(() => null)) || '(không có)';

    const saved = await this.repo.pages(runId);
    const byUrl = new Map(saved.map((p) => [p.url, p]));
    const serpPages = saved.filter((p) => p.position !== null);
    // A run made from a website has no Google results: its own pages are read instead.
    const topUrls =
      serpPages.length > 0
        ? topPageUrls(serpPages, MAX_VN_PAGES)
        : saved
            .filter((p) => p.fetchedAt && !p.crawlError)
            .slice(0, MAX_VN_PAGES)
            .map((p) => p.url);

    await onProgress(5, 'Đang đọc bài top và tìm nguồn nước ngoài');
    // The AI starts on the Vietnamese pages while the foreign ones are still being found.
    const limit = sharedLimit(AI_CONCURRENT);
    let total = 0;
    let done = 0;
    const noteAll = async (pages: Page[]) => {
      const readable = pages.filter((p) => p.read);
      total += readable.length;
      await Promise.all(
        chunk(readable, PAGES_PER_CALL).map((batch) =>
          limit(async () => {
            await this.note(keyword, productNote, batch);
            done += batch.length;
            await onProgress(
              5 + Math.floor((done / Math.max(total, EXPECTED_PAGES)) * 75),
              `AI đang đọc hết nội dung bài top và nguồn nước ngoài, xong ${done} trang`,
            );
          }),
        ),
      );
    };

    const fetchingTop = mapLimit(topUrls, FETCH_CONCURRENT, (url) => {
      const page = byUrl.get(url)!;
      return this.page(
        {
          url,
          title: page.title,
          query: run.focusKeyword,
          position: page.position,
          origin: 'vn',
        },
        page.contentText
          ? {
              text: page.contentText,
              wordCount: page.wordCount,
              publishedAt: page.publishedAt ?? null,
            }
          : null,
      );
    });
    const seen = new Set(saved.map((p) => normalizeUrl(p.url)));
    const findMore = async () => {
      const [queries, vnTop] = await Promise.all([
        this.queries(runId, keyword, productNote, serpPages),
        fetchingTop,
      ]);
      const thinVietnamese =
        vnTop.filter((p) => (p.wordCount ?? 0) >= MIN_ARTICLE_WORDS).length <
        THIN_VN_PAGES;
      const [foreignFound, relatedFound] = await Promise.all([
        this.find(
          runId,
          queries.foreign.slice(0, FOREIGN_SEARCHES),
          'foreign',
          seen,
        ),
        thinVietnamese
          ? this.find(
              runId,
              queries.related.slice(0, RELATED_SEARCHES),
              'vn',
              seen,
            )
          : [],
      ]);
      const extra = await mapLimit(
        [
          ...pickForeign(foreignFound, MAX_FOREIGN_PAGES),
          ...relatedFound.slice(0, Math.max(0, MAX_VN_PAGES - vnTop.length)),
        ],
        FETCH_CONCURRENT,
        (found) => this.page(found, null),
      );
      await noteAll(extra);
      return { queries, thinVietnamese, extra };
    };
    const [vnTop, { queries, thinVietnamese, extra }] = await Promise.all([
      fetchingTop.then(async (pages) => {
        await noteAll(pages);
        return pages;
      }),
      findMore(),
    ]);
    const pages = [...vnTop, ...extra];

    const useful = pages.filter((p) => p.points.length > 0);
    await onProgress(85, 'AI đang tổng hợp những ý bài viết cần có');
    const synthesis =
      useful.length > 0
        ? await this.summed(runId, keyword, productNote, thinVietnamese, useful)
        : null;

    return this.repo.saveReading({
      runId,
      keyword,
      relatedKeywords: queries.related,
      foreignQueries: queries.foreign,
      thinVietnamese,
      sources: pages.map(withoutText),
      synthesis,
      updatedAt: new Date().toISOString(),
    });
  }

  private async queries(
    runId: number,
    keyword: string,
    productNote: string,
    serpPages: { title: string | null }[],
  ): Promise<z.infer<typeof QueriesSchema>> {
    try {
      return await this.ai.call({
        task: 'competitor_reading_queries',
        tier: 'lite',
        promptFile: `${PROMPTS}reading-queries.md`,
        vars: {
          keyword,
          productNote,
          year: String(new Date().getFullYear()),
          titles:
            serpPages
              .slice(0, 10)
              .map((p) => p.title)
              .filter(Boolean)
              .join('\n') || '(không có)',
        },
        schema: QueriesSchema,
        temperature: 0.2,
        maxOutputTokens: 700,
        timeoutMs: 60_000,
      });
    } catch (error) {
      await this.warn(runId, 'Không tìm được nguồn nước ngoài', error);
      return { related: [], foreign: [] };
    }
  }

  /** New pages from the searches, taken in turn so one query cannot fill every slot. */
  private async find(
    runId: number,
    queries: string[],
    origin: Found['origin'],
    seen: Set<string>,
  ): Promise<Found[]> {
    const lists = await Promise.all(
      queries.map(async (query) => {
        try {
          const { results } = await this.serp.get(
            query,
            origin === 'foreign' ? { market: 'global' } : {},
          );
          return results.map((r) => ({ ...r, query }));
        } catch (error) {
          await this.warn(runId, `Tìm "${query}" lỗi`, error);
          return [];
        }
      }),
    );
    const found: Found[] = [];
    const domains = new Set<string>();
    const longest = Math.max(0, ...lists.map((l) => l.length));
    for (let i = 0; i < longest; i++)
      for (const list of lists) {
        const r = list[i];
        if (!r || !isReadablePage(r.url)) continue;
        const key = normalizeUrl(r.url);
        const domain = domainOf(r.url);
        if (seen.has(key) || domains.has(domain)) continue;
        if (origin === 'foreign' && domain.endsWith('.vn')) continue;
        seen.add(key);
        domains.add(domain);
        found.push({
          url: r.url,
          title: r.title,
          query: r.query,
          position: r.position,
          origin,
        });
      }
    return found;
  }

  private async page(
    found: Found,
    saved: {
      text: string;
      wordCount: number | null;
      publishedAt: string | null;
    } | null,
  ): Promise<Page> {
    const base: Page = {
      ...found,
      domain: domainOf(found.url),
      wordCount: saved?.wordCount ?? null,
      publishedAt: saved?.publishedAt ?? null,
      read: Boolean(saved),
      error: null,
      kind: null,
      authoritative: isAuthoritative(found.url),
      points: [],
      facts: [],
      questions: [],
      missing: null,
      text: saved?.text ?? '',
    };
    if (saved) return base;
    try {
      const page = await this.fetcher.fetchPage(found.url);
      if (!page.contentText) throw new Error('Trang không có nội dung để đọc');
      return {
        ...base,
        title: page.title ?? found.title,
        wordCount: page.wordCount,
        publishedAt: page.publishedAt ?? null,
        read: true,
        text: page.contentText,
      };
    } catch (error) {
      return {
        ...base,
        error: error instanceof Error ? error.message : 'Không đọc được trang',
      };
    }
  }

  /** Fills in what the AI read. A failed call leaves its pages without notes; the others still count. */
  private async note(keyword: string, productNote: string, batch: Page[]) {
    try {
      const { pages } = await this.ai.call({
        task: 'competitor_reading_notes',
        tier: 'lite',
        promptFile: `${PROMPTS}reading-notes.md`,
        vars: {
          keyword,
          productNote,
          pages: batch
            .map(
              (p, i) =>
                `=== TRANG ${i + 1} (${p.origin === 'vn' ? 'Việt Nam' : 'nước ngoài'}): ${p.title ?? p.domain}\n${p.text}`,
            )
            .join('\n\n'),
        },
        schema: NotesSchema,
        temperature: 0.1,
        maxOutputTokens: 5000,
        timeoutMs: AI_TIMEOUT_MS,
      });
      for (const note of pages) {
        const page = batch[note.page - 1];
        if (!page) continue;
        page.kind = note.kind;
        if (!note.relevant) {
          page.error = 'Nội dung không nói về từ khóa này';
          continue;
        }
        page.points = note.points.slice(0, 14);
        page.facts = verifiedFacts(note.facts, page.text).slice(0, 12);
        page.questions = note.questions.slice(0, 8);
        page.missing = note.missing || null;
      }
    } catch (error) {
      for (const page of batch) {
        page.read = false;
        page.error = `AI chưa đọc được: ${error instanceof Error ? error.message : 'lỗi không rõ'}`;
      }
    }
  }

  /** The strong model first, then the quick one, then the notes as they are. */
  private async summed(
    runId: number,
    keyword: string,
    productNote: string,
    thinVietnamese: boolean,
    pages: Page[],
  ): Promise<ReadingSynthesis> {
    let last: unknown;
    for (const tier of ['plan', 'lite'] as const)
      try {
        return await this.synthesis(
          keyword,
          productNote,
          thinVietnamese,
          pages,
          tier,
        );
      } catch (error) {
        last = error;
      }
    await this.warn(
      runId,
      'AI chưa tổng hợp được, bài dùng thẳng ghi chép của từng trang',
      last,
    );
    return plainSynthesis(keyword, pages);
  }

  private async synthesis(
    keyword: string,
    productNote: string,
    thinVietnamese: boolean,
    pages: Page[],
    tier: 'plan' | 'lite',
  ): Promise<ReadingSynthesis> {
    const result = await this.ai.call({
      task: 'competitor_reading_synthesis',
      tier,
      promptFile: `${PROMPTS}reading-synthesis.md`,
      vars: {
        keyword,
        productNote,
        today: new Date().toISOString().slice(0, 10),
        coverage: thinVietnamese
          ? 'Bài tiếng Việt còn ít. Lấy nguồn nước ngoài làm nền để bài này đi trước.'
          : 'Đã có nhiều bài tiếng Việt. Bài mới phải đủ ý chung và có thêm điều chưa ai nói.',
        notes: JSON.stringify(
          pages.map((p, i) => ({
            page: i + 1,
            origin: p.origin,
            official: p.authoritative,
            date: p.publishedAt,
            title: p.title,
            points: p.points,
            facts: p.facts.map((f) => f.text),
            questions: p.questions,
            missing: p.missing,
          })),
        ),
      },
      schema: SynthesisSchema,
      temperature: 0.2,
      maxOutputTokens: 6500,
      timeoutMs: tier === 'plan' ? SYNTHESIS_TIMEOUT_MS : AI_TIMEOUT_MS,
    });
    const topics = (list: z.infer<typeof LlmTopicSchema>[], max: number) =>
      list.slice(0, max).map(({ topic, detail, pages: from }) => ({
        topic,
        detail,
        sourceUrls: [
          ...new Set(from.map((n) => pages[n - 1]?.url).filter(Boolean)),
        ],
      }));
    return {
      searchNeed: result.searchNeed,
      mustHave: topics(result.mustHave, 12),
      opportunities: topics(result.opportunities, 8),
      updates: groundedUpdates(topics(result.updates, 8), pages).slice(0, 6),
      questions: result.questions.slice(0, 10),
      terms: result.terms.slice(0, 20),
      conclusion: result.conclusion.slice(0, 5),
    };
  }

  private warn(runId: number, what: string, error: unknown) {
    return this.repo.addNote(
      runId,
      `${what}: ${error instanceof Error ? error.message : 'lỗi không rõ'}`,
    );
  }
}

import { Inject, Optional } from '@nestjs/common';
import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { MAX_COMPETITOR_URLS_PER_RUN } from '@seo/shared';
import type { JobProgress } from '../../core/jobs/jobs.service';
import { COMPETITOR_QUEUE, DEFAULT_JOB_OPTIONS } from '../../core/jobs/queues';
import { RESTARTED, runRestartSafe } from '../../core/jobs/restart-safe';
import {
  runModelsForJob,
  withRunModels,
  type RunModels,
} from '../../core/llm/run-models';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import { CompetitorRepo } from './competitor.repo';
import { DomainKeywordsService } from './domain-keywords.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { isCrawledPageTopicMismatch } from './page-classifier';
import { PageClassifierService } from './page-classifier.service';
import { PageFetcherService } from './page-fetcher.service';
import { ReadingService } from './reading.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SerpDiscoveryService } from './serp-discovery.service';
import {
  MAX_CRAWL_SUBPAGES_PER_DOMAIN,
  SitemapExplorerService,
} from './sitemap-explorer.service';

export type CompetitorJob = { aiModels?: RunModels } & (
  | { runId: number; step: 'serp' }
  | { runId: number; step: 'selection' }
  | { runId: number; step: 'domain' }
  | { runId: number; step: 'add_domain'; domain: string }
  | { runId: number; step: 'review'; roundId: number }
  | { runId: number; step: 'outline' }
  | { runId: number; step: 'reading' }
);

/** Two at once, so a short run does not wait behind a long one. */
@Processor(COMPETITOR_QUEUE, {
  concurrency: 2,
  maxStalledCount: 3,
  // Reading many pages can hold the small server's CPU longer than the default 30 s: the job was then taken for dead and run twice.
  lockDuration: 180_000,
})
export class CompetitorProcessor extends WorkerHost {
  constructor(
    @InjectQueue(COMPETITOR_QUEUE)
    private readonly queue: Queue<CompetitorJob>,
    private readonly repo: CompetitorRepo,
    private readonly discovery: SerpDiscoveryService,
    private readonly fetcher: PageFetcherService,
    private readonly comparison: ComparisonService,
    private readonly domainKeywords: DomainKeywordsService,
    private readonly pageClassifier: PageClassifierService,
    private readonly candidateService: CandidateService,
    private readonly multiAiReview: MultiAiReviewService,
    private readonly referenceOutline: ReferenceOutlineService,
    @Optional()
    @Inject(SitemapExplorerService)
    private readonly sitemapExplorer: SitemapExplorerService | null = null,
    @Optional()
    @Inject(ReadingService)
    private readonly reading: ReadingService | null = null,
  ) {
    super();
  }

  process(
    job: Job<CompetitorJob>,
    token?: string,
  ): ReturnType<CompetitorProcessor['runStep']> {
    const { data } = job;
    const roundId = data.step === 'review' ? data.roundId : undefined;
    return withRunModels(data.aiModels, () =>
      runRestartSafe(job, token, {
        work: () => this.runStep(job),
        beat: () => this.repo.beat(data.runId, roundId),
        fail: (message) => this.failed(data, message),
        paused: async () => {
          const at = job.progress as Partial<JobProgress> | number;
          const percent = typeof at === 'number' ? at : (at?.percent ?? 0);
          await job.updateProgress({
            percent,
            label: RESTARTED,
          } satisfies JobProgress);
        },
      }),
    );
  }

  private async failed(data: CompetitorJob, message: string): Promise<void> {
    if (data.step === 'review')
      await this.repo.finishReviewRound(data.roundId, 'failed', message);
    else if (data.step === 'outline')
      await this.repo.addNote(
        data.runId,
        `Tạo dàn ý tham khảo lỗi: ${message}`,
      );
    else if (data.step === 'reading')
      await this.repo.addNote(
        data.runId,
        `Đọc toàn bộ bài top lỗi: ${message}`,
      );
    else await this.repo.setStatus(data.runId, 'failed', message);
  }

  /** The run is still useful without the reading, so a failure is only noted. */
  private async readTopPages(
    runId: number,
    at: (percent: number, label: string) => Promise<unknown>,
  ): Promise<void> {
    if (!this.reading) return;
    try {
      await this.reading.read(runId, at);
    } catch (error) {
      await this.repo.addNote(
        runId,
        `Đọc toàn bộ bài top lỗi: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private async runStep(job: Job<CompetitorJob>): Promise<{
    runId: number;
    nextJobId?: string;
    nextLabel?: string;
    roundId?: number;
  }> {
    const { runId, step } = job.data;
    const at = (percent: number, label: string) =>
      job.updateProgress({ percent, label } satisfies JobProgress);
    if (step === 'outline') {
      await at(15, 'AI đang tổng hợp dàn ý tham khảo');
      await this.referenceOutline.generate(runId);
      await job.updateProgress(100);
      return { runId };
    }

    if (step === 'reading') {
      if (!this.reading) throw new Error('ReadingService chưa sẵn sàng');
      await this.reading.read(runId, at);
      await job.updateProgress(100);
      return { runId };
    }

    if (step === 'review') {
      const { roundId } = job.data;
      await at(5, 'AI đang đánh giá từ khóa');
      const round = await this.multiAiReview.runRound(
        runId,
        roundId,
        async (pct) => {
          await at(Math.min(90, pct), `AI đang đánh giá từ khóa, xong ${pct}%`);
        },
      );
      if (round.status === 'done' || round.status === 'partial') {
        try {
          await at(92, 'AI đang tổng hợp dàn ý tham khảo');
          await this.referenceOutline.generate(runId, roundId);
        } catch (error) {
          const msg =
            error instanceof Error ? error.message : 'Lỗi tổng hợp dàn ý';
          await this.repo.addNote(
            runId,
            `Không tự tổng hợp được dàn ý tham khảo (kết quả chấm từ khóa vẫn giữ nguyên): ${msg}`,
          );
        }
      }
      await job.updateProgress(100);
      return { runId, roundId };
    }

    if (step === 'add_domain') {
      if (!this.sitemapExplorer) {
        throw new Error('SitemapExplorerService chưa sẵn sàng');
      }
      const run = await this.repo.run(runId);
      if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
      const filterKw =
        run.researchMode === 'domain'
          ? (run.secondaryKeywords[0] ?? '')
          : run.focusKeyword;
      await at(15, `Đang tìm trang của ${job.data.domain}`);
      const { urlsToCrawl } = await this.sitemapExplorer.exploreSingleDomain(
        runId,
        job.data.domain,
        filterKw,
        MAX_CRAWL_SUBPAGES_PER_DOMAIN + 1,
      );
      await at(40, `Tìm thấy ${urlsToCrawl.length} trang để đọc`);
      if (urlsToCrawl.length > 0) {
        await this.fetcher.crawlUrls(
          runId,
          urlsToCrawl,
          async (completed, total) => {
            await at(
              40 + Math.floor((completed / total) * 40),
              `Đang đọc trang đối thủ, xong ${completed}/${total}`,
            );
          },
        );
      }
      await this.repo.refreshDomainCrawlCounts?.(runId);
      await at(85, 'Đang phân loại và lọc trang lệch chủ đề');
      await this.pageClassifier.classifyRun(runId);
      await this.pruneOffTopicDiscoveredPages(runId);
      await at(92, 'Đang rút từ khóa và so sánh với Hupuna');
      await this.candidateService.extractForRun(runId);
      await this.comparison.compare(runId);
      await this.repo.setStatus(runId, 'done');
      await job.updateProgress(100);
      return { runId };
    }

    if (step === 'domain') {
      if (this.sitemapExplorer) {
        const run = await this.repo.run(runId);
        if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
        await this.repo.setStatus(runId, 'sitemap_loading');
        await at(10, `Đang đọc sitemap của ${run.focusKeyword}`);
        const filterKw = run.secondaryKeywords[0] ?? '';
        const { urlsToCrawl } = await this.sitemapExplorer.exploreSingleDomain(
          runId,
          run.focusKeyword,
          filterKw,
          20,
        );
        await at(35, `Tìm thấy ${urlsToCrawl.length} trang để đọc`);
        if (urlsToCrawl.length > 0) {
          await this.repo.setSelectedUrls(runId, urlsToCrawl);
          await this.repo.setStatus(runId, 'crawling');
          await this.fetcher.crawlUrls(
            runId,
            urlsToCrawl,
            async (completed, total) => {
              await at(
                35 + Math.floor((completed / total) * 45),
                `Đang đọc trang đối thủ, xong ${completed}/${total}`,
              );
            },
          );
        }
        await this.repo.refreshDomainCrawlCounts?.(runId);
        await this.repo.setStatus(runId, 'analyzing');
        await at(84, 'Đang phân loại và lọc trang lệch chủ đề');
        await this.pageClassifier.classifyRun(runId);
        await this.pruneOffTopicDiscoveredPages(runId);
        await at(90, 'Đang rút từ khóa và so sánh với Hupuna');
        await this.candidateService.extractForRun(runId);
        await this.comparison.compare(runId);
        await this.repo.setStatus(
          runId,
          urlsToCrawl.length > 0 ? 'done' : 'partial',
        );
        await job.updateProgress(100);
        const autoReview = await this.enqueueAutoReview(runId, job.id);
        if (autoReview) return autoReview;
      } else {
        await at(10, 'Đang đọc tên miền đối thủ');
        await this.domainKeywords.analyzeRun(runId);
        await at(85, 'Đang rút từ khóa từ các trang');
        await this.candidateService.extractForRun(runId);
        await job.updateProgress(100);
        const autoReview = await this.enqueueAutoReview(runId, job.id);
        if (autoReview) return autoReview;
      }
    } else if (step === 'serp') {
      await at(10, 'Đang lấy kết quả tìm kiếm Google');
      await this.discovery.discover(runId);
      const run = await this.repo.run(runId);
      if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);

      let urls: string[];
      if (this.sitemapExplorer) {
        await at(35, 'Đang đọc sitemap của các website đối thủ');
        const explored = await this.sitemapExplorer.exploreRunFromSerp(
          runId,
          async (pct) => {
            await at(
              35 + Math.floor((pct / 100) * 55),
              `Đang đọc sitemap của các website đối thủ, xong ${pct}%`,
            );
          },
        );
        urls = explored.urlsToCrawl;
      } else {
        urls = (await this.repo.pages(runId))
          .sort(
            (left, right) =>
              (left.position ?? Infinity) - (right.position ?? Infinity),
          )
          .slice(0, MAX_COMPETITOR_URLS_PER_RUN)
          .map((page) => page.url);
      }

      if (urls.length > 0) {
        await this.repo.setSelectedUrls(runId, urls);
        const nextJobId = `${job.id}-selection`;
        await this.queue.add(
          COMPETITOR_QUEUE,
          { runId, step: 'selection', ...runModelsForJob() },
          {
            jobId: nextJobId,
            ...DEFAULT_JOB_OPTIONS,
            attempts: 3,
            backoff: { type: 'fixed', delay: 1000 },
          },
        );
        await job.updateProgress(100);
        return this.sitemapExplorer
          ? {
              runId,
              nextJobId,
              nextLabel: 'Crawl trang con & trích xuất từ khóa',
            }
          : { runId, nextJobId };
      }

      if (this.sitemapExplorer) {
        await this.repo.setStatus(runId, 'partial');
      }
      await job.updateProgress(100);
    } else {
      const run = await this.repo.run(runId);
      if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
      if (
        run.selectedUrls.length < 1 ||
        run.selectedUrls.length > MAX_COMPETITOR_URLS_PER_RUN
      )
        throw new Error(`Cần chọn từ 1 đến ${MAX_COMPETITOR_URLS_PER_RUN} URL`);
      await this.repo.setStatus(runId, 'crawling');
      await at(10, `Đang đọc ${run.selectedUrls.length} trang đối thủ`);
      await this.fetcher.crawlRun(runId, async (completed, total) => {
        await at(
          10 + Math.floor((completed / total) * 25),
          `Đang đọc trang đối thủ, xong ${completed}/${total}`,
        );
      });
      await this.repo.refreshDomainCrawlCounts?.(runId);
      const afterCrawlStatus = (await this.repo.run(runId))?.status ?? 'done';
      await this.repo.setStatus(runId, 'analyzing');
      const withReading = run.researchMode !== 'domain' && this.reading;
      const compareAll = async () => {
        if (!withReading)
          await at(36, 'Đang phân loại và lọc trang lệch chủ đề');
        await this.pageClassifier.classifyRun(runId);
        await this.pruneOffTopicDiscoveredPages(runId);
        if (!withReading)
          await at(38, 'Đang rút từ khóa và so sánh với Hupuna');
        await this.candidateService.extractForRun(runId);
        await this.comparison.compare(runId);
      };
      // Reading only needs the ranking pages, which are never pruned, so both go on at once.
      const [compared] = await Promise.allSettled([
        compareAll(),
        withReading
          ? this.readTopPages(runId, (percent, label) =>
              at(36 + Math.floor(percent * 0.62), label),
            )
          : undefined,
      ]);
      if (compared.status === 'rejected') throw compared.reason;
      await this.repo.setStatus(
        runId,
        afterCrawlStatus === 'partial' ? 'partial' : 'done',
      );
      await job.updateProgress(100);
      const autoReview = await this.enqueueAutoReview(runId, job.id);
      if (autoReview) return autoReview;
    }
    return { runId };
  }

  /** Loại bỏ các trang con từ sitemap/internal_link mà sau khi crawl đọc title/H1 có dấu xác nhận hoàn toàn lệch chủ đề. */
  private async pruneOffTopicDiscoveredPages(runId: number): Promise<void> {
    if (typeof this.repo.deletePagesByIds !== 'function') return;
    const run = await this.repo.run(runId);
    if (!run) return;
    const seedKeyword =
      run.researchMode === 'domain'
        ? (run.secondaryKeywords[0] ?? '')
        : run.focusKeyword;
    if (!seedKeyword.trim()) return;

    const [pages, sections] = await Promise.all([
      this.repo.pages(runId),
      this.repo.sections(runId),
    ]);
    const headingsByPage = new Map<number, string[]>();
    for (const s of sections) {
      const list = headingsByPage.get(s.pageId) ?? [];
      list.push(s.text);
      headingsByPage.set(s.pageId, list);
    }

    const offTopicIds: number[] = [];
    for (const page of pages) {
      // Never auto-delete direct SERP results; only prune discovered sitemap/internal_link false positives
      if (page.source === 'serp' || !page.fetchedAt || page.crawlError) {
        continue;
      }
      if (
        isCrawledPageTopicMismatch({
          seedKeyword,
          title: page.title,
          h1: page.h1,
          headings: headingsByPage.get(page.id) ?? [],
        })
      ) {
        offTopicIds.push(page.id);
      }
    }

    if (offTopicIds.length > 0) {
      await this.repo.deletePagesByIds(runId, offTopicIds);
      await this.repo.addNote(
        runId,
        `Đã tự động loại ${offTopicIds.length} trang con từ sitemap lệch chủ đề sau khi đối chiếu tiêu đề tiếng Việt có dấu.`,
      );
    }
  }

  /** Tự động nối tiếp bước Đánh giá đa AI & Tổng hợp dàn ý ngay sau khi trích xong từ khóa ứng viên. */
  private async enqueueAutoReview(
    runId: number,
    parentJobId: string | undefined,
  ): Promise<{
    runId: number;
    nextJobId: string;
    nextLabel: string;
    roundId: number;
  } | null> {
    if (typeof this.multiAiReview.estimate !== 'function') return null;
    try {
      const active = await this.repo.activeReviewRound(runId);
      if (active) return null;
      const estimate = await this.multiAiReview.estimate(runId);
      if (estimate.providers.length === 0 || estimate.candidateCount === 0) {
        return null;
      }
      const run = await this.repo.run(runId);
      const round = await this.repo.createReviewRound({
        runId,
        providers: estimate.providers,
        candidateCount: estimate.candidateCount,
        plannedCalls: estimate.plannedCalls,
        startedBy: run?.startedBy ?? 'auto',
      });
      const nextJobId = `${parentJobId ?? `run-${runId}`}-review-${round.id}`;
      await this.queue.add(
        COMPETITOR_QUEUE,
        {
          runId,
          step: 'review',
          roundId: round.id,
          ...runModelsForJob(),
        },
        {
          jobId: nextJobId,
          ...DEFAULT_JOB_OPTIONS,
          attempts: 1,
        },
      );
      return {
        runId,
        nextJobId,
        nextLabel: 'Đánh giá đa AI & tổng hợp dàn ý',
        roundId: round.id,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      await this.repo.addNote(
        runId,
        `Không tự khởi chạy đánh giá đa AI (có thể bấm thủ công ở tab Từ khóa đề xuất): ${msg}`,
      );
      return null;
    }
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis worker errors are surfaced through BullMQ; run data stays intact.
  }
}

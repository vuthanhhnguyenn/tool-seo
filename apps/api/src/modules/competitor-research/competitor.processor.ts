import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';
import type { Job, Queue } from 'bullmq';
import { MAX_COMPETITOR_URLS_PER_RUN } from '@seo/shared';
import { COMPETITOR_QUEUE, DEFAULT_JOB_OPTIONS } from '../../core/jobs/queues';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import { CompetitorRepo } from './competitor.repo';
import { DomainKeywordsService } from './domain-keywords.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { PageClassifierService } from './page-classifier.service';
import { PageFetcherService } from './page-fetcher.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SerpDiscoveryService } from './serp-discovery.service';

export type CompetitorJob =
  | { runId: number; step: 'serp' }
  | { runId: number; step: 'selection' }
  | { runId: number; step: 'domain' }
  | { runId: number; step: 'review'; roundId: number }
  | { runId: number; step: 'outline' };

@Processor(COMPETITOR_QUEUE)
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
  ) {
    super();
  }

  async process(
    job: Job<CompetitorJob>,
  ): Promise<{
    runId: number;
    nextJobId?: string;
    nextLabel?: string;
    roundId?: number;
  }> {
    const { runId, step } = job.data;
    try {
      if (step === 'outline') {
        await job.updateProgress(15);
        await this.referenceOutline.generate(runId);
        await job.updateProgress(100);
        return { runId };
      }

      if (step === 'review') {
        const { roundId } = job.data;
        await job.updateProgress(5);
        const round = await this.multiAiReview.runRound(
          runId,
          roundId,
          async (pct) => {
            await job.updateProgress(Math.min(90, pct));
          },
        );
        if (round.status === 'done' || round.status === 'partial') {
          try {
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

      if (step === 'domain') {
        await job.updateProgress(10);
        await this.domainKeywords.analyzeRun(runId);
        await job.updateProgress(85);
        await this.candidateService.extractForRun(runId);
        await job.updateProgress(100);
        const autoReview = await this.enqueueAutoReview(runId, job.id);
        if (autoReview) return autoReview;
      } else if (step === 'serp') {
        await job.updateProgress(10);
        await this.discovery.discover(runId);
        const run = await this.repo.run(runId);
        if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
        const urls = (await this.repo.pages(runId))
          .sort(
            (left, right) =>
              (left.position ?? Infinity) - (right.position ?? Infinity),
          )
          .slice(0, MAX_COMPETITOR_URLS_PER_RUN)
          .map((page) => page.url);

        if (urls.length > 0) {
          await this.repo.setSelectedUrls(runId, urls);
          const nextJobId = `${job.id}-selection`;
          await this.queue.add(
            COMPETITOR_QUEUE,
            { runId, step: 'selection' },
            {
              jobId: nextJobId,
              ...DEFAULT_JOB_OPTIONS,
              attempts: 3,
              backoff: { type: 'fixed', delay: 1000 },
            },
          );
          await job.updateProgress(100);
          return { runId, nextJobId };
        }

        await job.updateProgress(100);
      } else {
        const run = await this.repo.run(runId);
        if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
        if (
          run.selectedUrls.length < 1 ||
          run.selectedUrls.length > MAX_COMPETITOR_URLS_PER_RUN
        )
          throw new Error(
            `Cần chọn từ 1 đến ${MAX_COMPETITOR_URLS_PER_RUN} URL`,
          );
        await this.repo.setStatus(runId, 'crawling');
        await job.updateProgress(20);
        await this.fetcher.crawlRun(runId, async (completed, total) => {
          await job.updateProgress(20 + Math.floor((completed / total) * 60));
        });
        const afterCrawlStatus = (await this.repo.run(runId))?.status ?? 'done';
        await this.repo.setStatus(runId, 'analyzing');
        await job.updateProgress(85);
        await this.pageClassifier.classifyRun(runId);
        await job.updateProgress(92);
        await this.candidateService.extractForRun(runId);
        await this.comparison.compare(runId);
        await this.repo.setStatus(
          runId,
          afterCrawlStatus === 'partial' ? 'partial' : 'done',
        );
        await job.updateProgress(100);
        const autoReview = await this.enqueueAutoReview(runId, job.id);
        if (autoReview) return autoReview;
      }
      return { runId };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (step === 'review') {
        await this.repo.finishReviewRound(job.data.roundId, 'failed', message);
      } else if (step === 'outline') {
        await this.repo.addNote(runId, `Tạo dàn ý tham khảo lỗi: ${message}`);
      } else {
        await this.repo.setStatus(runId, 'failed', message);
      }
      throw error;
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
        { runId, step: 'review', roundId: round.id },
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

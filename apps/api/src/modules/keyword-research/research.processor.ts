import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import { Optional } from '@nestjs/common';
import type { Job } from 'bullmq';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import { RESTARTED, runRestartSafe } from '../../core/jobs/restart-safe';
import { withRunModels, type RunModels } from '../../core/llm/run-models';
import { WriterKnowledge } from '../../core/writer/writer-knowledge';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { GroupService } from './group.service';
import { LocationService } from './location.service';
import { ResearchRepo } from './research.repo';

export type ResearchJob = {
  runId: number;
  step: 'collect' | 'filter' | 'cluster' | 'assign' | 'locations';
  aiModels?: RunModels;
};

/** Two at once, so a short run does not wait behind a long one. */
@Processor(RESEARCH_QUEUE, { concurrency: 2, maxStalledCount: 3 })
export class ResearchProcessor extends WorkerHost {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly collector: CollectService,
    private readonly filterer: FilterService,
    private readonly grouper: GroupService,
    private readonly locator: LocationService,
    @Optional() private readonly knowledge: WriterKnowledge | null = null,
  ) {
    super();
  }

  process(job: Job<ResearchJob>, token?: string): Promise<{ runId: number }> {
    const { runId, step, aiModels } = job.data;
    // Gom địa điểm tự giữ lỗi trong ghi chú của run, run không đổi trạng thái.
    const ownsRun = step !== 'locations';
    return withRunModels(aiModels, () =>
      runRestartSafe(job, token, {
        work: () => this.runStep(job),
        beat: async () => {
          if (ownsRun) await this.repo.beat(runId);
        },
        fail: async (message) => {
          if (ownsRun) await this.repo.setStatus(runId, 'failed', message);
        },
        paused: async () => {
          if (ownsRun) await this.repo.progress(runId, 0, RESTARTED);
        },
      }),
    );
  }

  private async runStep(job: Job<ResearchJob>): Promise<{ runId: number }> {
    const data = job.data;
    if (data.step === 'collect') {
      // A run cut off after collecting goes on from there.
      if ((await this.repo.run(data.runId))?.status !== 'filtering') {
        await this.lookForNewProduct(data.runId);
        await this.collector.collect(data.runId, () =>
          this.filterer.filterNew(data.runId),
        );
      }
      await job.updateProgress(50);
      await this.filterer.filter(data.runId);
    } else if (data.step === 'filter') {
      await this.filterer.filter(data.runId);
    } else if (data.step === 'locations') {
      await this.locator.gather(data.runId, (p) => job.updateProgress(p));
    } else {
      if (data.step === 'assign') await this.grouper.assign(data.runId);
      else await this.grouper.group(data.runId);
      await this.repo.progress(data.runId, 100, 'Đã gom cụm');
      await this.repo.setStatus(data.runId, 'done');
    }
    await job.updateProgress(100);
    return { runId: data.runId };
  }

  /** Judged against the catalog, a product the company does not sell yet would lose the very words the user asked for. */
  private async lookForNewProduct(runId: number): Promise<void> {
    if (!this.knowledge) return;
    const run = await this.repo.run(runId);
    if (run && !run.newProduct && (await this.knowledge.allNew(run.seeds)))
      await this.repo.markNewProduct(
        runId,
        'Danh mục chưa có sản phẩm này nên lượt chạy theo hướng sản phẩm mới, giữ cả từ về hàng chưa bán.',
      );
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis can be down while the API stays up.
  }
}

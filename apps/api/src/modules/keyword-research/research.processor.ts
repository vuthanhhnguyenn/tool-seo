import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { AiRunModels } from '@seo/shared';
import type { Job } from 'bullmq';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import { withRunModels } from '../../core/llm/run-models';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { GroupService } from './group.service';
import { LocationService } from './location.service';
import { ResearchRepo } from './research.repo';

export type ResearchJob = {
  runId: number;
  step: 'collect' | 'filter' | 'cluster' | 'assign' | 'locations';
  aiModels?: AiRunModels;
};

@Processor(RESEARCH_QUEUE)
export class ResearchProcessor extends WorkerHost {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly collector: CollectService,
    private readonly filterer: FilterService,
    private readonly grouper: GroupService,
    private readonly locator: LocationService,
  ) {
    super();
  }

  process(job: Job<ResearchJob>): Promise<{ runId: number }> {
    return withRunModels(job.data.aiModels, () => this.runStep(job));
  }

  private async runStep(job: Job<ResearchJob>): Promise<{ runId: number }> {
    const data = job.data;
    try {
      if (data.step === 'collect') {
        await this.collector.collect(data.runId, () =>
          this.filterer.filterNew(data.runId),
        );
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
    } catch (error) {
      // Gom địa điểm tự giữ lỗi trong ghi chú của run, run không đổi trạng thái.
      if (data.step !== 'locations') {
        const message = error instanceof Error ? error.message : String(error);
        await this.repo.setStatus(data.runId, 'failed', message);
      }
      throw error;
    }
    await job.updateProgress(100);
    return { runId: data.runId };
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis can be down while the API stays up.
  }
}

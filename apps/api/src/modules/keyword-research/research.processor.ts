import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { RESEARCH_QUEUE } from '../../core/jobs/queues';
import { ClusterService } from './cluster.service';
import { CollectService } from './collect.service';
import { FilterService } from './filter.service';
import { LocationService } from './location.service';
import { ResearchRepo } from './research.repo';
import { SerpStepService } from './serp-step.service';

export type ResearchJob =
  | { runId: number; step: 'collect' | 'filter' | 'cluster' | 'locations' }
  | { runId: number; step: 'search'; lookups: number };

@Processor(RESEARCH_QUEUE)
export class ResearchProcessor extends WorkerHost {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly collector: CollectService,
    private readonly filterer: FilterService,
    private readonly searcher: SerpStepService,
    private readonly clusterer: ClusterService,
    private readonly locator: LocationService,
  ) {
    super();
  }

  async process(job: Job<ResearchJob>): Promise<{ runId: number }> {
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
        if (
          data.step === 'search' &&
          !(await this.searcher.alreadySearched(data.runId))
        ) {
          await this.searcher.search(data.runId, data.lookups);
          await job.updateProgress(50);
        }
        await this.clusterer.cluster(data.runId);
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

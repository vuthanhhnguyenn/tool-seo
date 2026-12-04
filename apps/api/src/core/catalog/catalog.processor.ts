import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { CATALOG_QUEUE } from '../jobs/queues';
import { CatalogService, type SyncResult } from './catalog.service';

@Processor(CATALOG_QUEUE)
export class CatalogProcessor extends WorkerHost {
  constructor(private readonly catalog: CatalogService) {
    super();
  }

  async process(job: Job): Promise<SyncResult> {
    const result = await this.catalog.sync((p) => job.updateProgress(p));
    await job.updateProgress(100);
    return result;
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis can be down while the API stays up.
  }
}

import { Injectable } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { WRITING_QUEUE, type WritingBatchQueueData } from '../../core/jobs/queues';
import { BatchesService } from './batches.service';

@Processor(WRITING_QUEUE, { concurrency: 2 })
@Injectable()
export class BatchesProcessor extends WorkerHost {
  constructor(private readonly batches: BatchesService) {
    super();
  }

  process(job: Job<WritingBatchQueueData>) {
    return this.batches.processQueueJob(job.data);
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis connection errors are retried by BullMQ; recovery reconciles Mongo rows.
  }
}

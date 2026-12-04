import { Inject, Injectable } from '@nestjs/common';
import { OnWorkerEvent, Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { DB, type Db } from '../db/db.module';
import { demoRuns } from '../db/schema';
import { DEMO_QUEUE, type DemoJobData, type DemoJobResult } from './queues';

const STEP_COUNT = 10;
const STEP_DELAY_MS = 1000;

@Processor(DEMO_QUEUE)
@Injectable()
export class DemoProcessor extends WorkerHost {
  constructor(@Inject(DB) private readonly db: Db) {
    super();
  }

  async process(job: Job<DemoJobData>): Promise<DemoJobResult> {
    for (let step = 1; step <= STEP_COUNT; step++) {
      await new Promise((resolve) => setTimeout(resolve, STEP_DELAY_MS));
      await job.updateProgress(step * 10);
    }

    const finishedAt = new Date().toISOString();
    const [run] = await this.db
      .insert(demoRuns)
      .values({
        jobId: job.id ?? '',
        startedBy: job.data.startedBy,
        createdAt: finishedAt,
      })
      .returning();

    return { runId: run.id, finishedAt };
  }

  @OnWorkerEvent('error')
  onError(): void {
    // Redis can be down while the API stays up; BullMQ emits the error here.
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { JobStateSchema, type JobStatus } from '@seo/shared';
import {
  JOB_QUEUES,
  QUEUE_NAMES,
  type JobQueues,
  type StatusJob,
} from './queues';

/** A job may say what it is doing next to its percent. */
export type JobProgress = { percent: number; label?: string };

@Injectable()
export class JobsService {
  constructor(@Inject(JOB_QUEUES) private readonly queues: JobQueues) {}

  async getStatus(id: string): Promise<JobStatus | null> {
    for (const name of QUEUE_NAMES) {
      const job = await this.queues[name].getJob(id);
      if (job) return await this.toStatus(name, id, job);
    }
    return null;
  }

  private async toStatus(
    name: string,
    id: string,
    job: StatusJob,
  ): Promise<JobStatus> {
    const { progress } = job;
    const at =
      typeof progress === 'number'
        ? { percent: progress }
        : (progress as Partial<JobProgress> | undefined);
    const parsedState = JobStateSchema.safeParse(await job.getState());

    return {
      id,
      name,
      state: parsedState.success ? parsedState.data : 'unknown',
      progress: at?.percent ?? 0,
      label: at?.label,
      result: job.returnvalue,
      error: job.failedReason,
    };
  }
}

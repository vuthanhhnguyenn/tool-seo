import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ENV, type Env } from '../../core/config/env';
import { IMAGES_QUEUE } from './queue';

type ImageJobData = { prompt: string; imageId?: string };
type ImageRecord = { id: string; prompt: string; mime: string; model: string | null; createdAt: string };

@Processor(IMAGES_QUEUE, { concurrency: 5 })
@Injectable()
export class ImagesProcessor extends WorkerHost {
  constructor(@Inject(ENV) private readonly env: Env) { super(); }

  async process(job: Job<ImageJobData>) {
    const path = job.data.imageId
      ? `/images/${encodeURIComponent(job.data.imageId)}/edit`
      : '/images/generate';
    const response = await fetch(`${this.env.WRITER_URL}${path}`, {
      method: 'POST',
      headers: { 'x-internal-key': this.env.API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: job.data.prompt }),
      signal: AbortSignal.timeout(330000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { message?: string; detail?: string } | null;
      throw new Error(data?.message ?? data?.detail ?? `Writer trả HTTP ${response.status}`);
    }
    return response.json() as Promise<ImageRecord>;
  }
}

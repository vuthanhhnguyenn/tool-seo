import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Inject, Injectable } from '@nestjs/common';
import type { Job } from 'bullmq';
import { ENV, type Env } from '../../core/config/env';
import { ARTICLE_IMAGES_QUEUE } from './queue';
import type { ImageJobData } from './article-images.controller';

@Processor(ARTICLE_IMAGES_QUEUE, { concurrency: 5 })
@Injectable()
export class ArticleImagesProcessor extends WorkerHost {
  constructor(@Inject(ENV) private readonly env: Env) { super(); }

  async process(job: Job<ImageJobData>): Promise<void> {
    const { articleId, draftVersionId, index, accept, change } = job.data;
    const route = `${index}/generate-text`;
    const response = await fetch(`${this.env.WRITER_URL}/writing/articles/${articleId}/images/${route}`, {
      method: 'POST',
      headers: { 'x-internal-key': this.env.API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ draftVersionId, accept: accept === true, requestId: job.id, change: change?.trim() }),
      signal: AbortSignal.timeout(330000),
    });
    if (!response.ok) {
      const data = await response.json().catch(() => null) as { message?: string } | null;
      throw new Error(data?.message ?? `Writer trả HTTP ${response.status}`);
    }
  }
}

import { InjectQueue } from '@nestjs/bullmq';
import { BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, Post } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ENV, type Env } from '../../core/config/env';
import { ARTICLE_IMAGES_QUEUE } from './queue';

export type ImageJobData = { articleId: number; draftVersionId: number; index: number };

@Controller('article-image-jobs')
export class ArticleImagesController {
  constructor(
    @InjectQueue(ARTICLE_IMAGES_QUEUE) private readonly queue: Queue<ImageJobData>,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Post()
  async create(@Body() body: ImageJobData) {
    if (!Number.isInteger(body.articleId) || body.articleId < 1 ||
        !Number.isInteger(body.draftVersionId) || body.draftVersionId < 1 ||
        !Number.isInteger(body.index) || body.index < 0 || body.index > 5) {
      throw new BadRequestException('Thông tin tạo ảnh không hợp lệ');
    }
    const job = await this.queue.add('generate', body, { removeOnComplete: { age: 86400 }, removeOnFail: { age: 86400 } });
    return { jobId: job.id };
  }

  @Post('status')
  async statuses(@Body() body: { jobIds?: unknown }) {
    if (!Array.isArray(body.jobIds) || body.jobIds.length === 0 || body.jobIds.length > 20 ||
        body.jobIds.some((id) => typeof id !== 'string' || id.length === 0)) {
      throw new BadRequestException('Danh sách tác vụ ảnh không hợp lệ');
    }
    return Promise.all((body.jobIds as string[]).map(async (id) => {
      const job = await this.queue.getJob(id);
      if (!job) return { jobId: id, state: 'failed', error: 'Không tìm thấy tác vụ ảnh', queueMs: null, generationMs: null };
      const state = await job.getState();
      return {
        jobId: id,
        state,
        error: state === 'failed' ? job.failedReason : null,
        queueMs: job.processedOn && job.timestamp ? job.processedOn - job.timestamp : null,
        generationMs: job.finishedOn && job.processedOn ? job.finishedOn - job.processedOn : null,
      };
    }));
  }

  @Get(':id')
  async status(@Param('id') id: string) {
    const job = await this.queue.getJob(id);
    if (!job) throw new NotFoundException('Không tìm thấy tác vụ ảnh');
    const state = await job.getState();
    return {
      state,
      error: state === 'failed' ? job.failedReason : null,
      queueMs: job.processedOn && job.timestamp ? job.processedOn - job.timestamp : null,
      generationMs: job.finishedOn && job.processedOn ? job.finishedOn - job.processedOn : null,
    };
  }
}

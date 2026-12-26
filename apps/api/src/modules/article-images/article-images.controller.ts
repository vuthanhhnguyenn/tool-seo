import { InjectQueue } from '@nestjs/bullmq';
import { BadGatewayException, BadRequestException, Body, Controller, Get, Inject, NotFoundException, Param, ParseIntPipe, Post, Query } from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ENV, type Env } from '../../core/config/env';
import { ARTICLE_IMAGES_QUEUE } from './queue';

export type ImageJobData = { articleId: number; draftVersionId: number; index: number; accept?: boolean; change?: string };

const MAX_CHANGE = 1000;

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
        !Number.isInteger(body.index) || body.index < 0 || body.index > 5 ||
        (body.accept !== undefined && typeof body.accept !== 'boolean') ||
        (body.change !== undefined && (typeof body.change !== 'string' || !body.change.trim() || body.change.length > MAX_CHANGE))) {
      throw new BadRequestException('Thông tin tạo ảnh không hợp lệ');
    }
    const job = await this.queue.add('generate', body, { removeOnComplete: { age: 86400 }, removeOnFail: { age: 86400 } });
    return { jobId: job.id };
  }

  /** Pictures of one article still being made, so a page opened again shows them. */
  @Get()
  async running(@Query('articleId', ParseIntPipe) articleId: number) {
    const jobs = await this.queue.getJobs(['active', 'waiting', 'delayed']);
    return jobs
      .filter((job) => job?.data.articleId === articleId)
      .map((job) => ({ jobId: job.id, index: job.data.index }));
  }

  /** A waiting job is taken out; for one being drawn the Writer is told to throw the picture away. */
  @Post('cancel')
  async cancel(@Body() body: { jobIds?: unknown }) {
    await Promise.all(this.ids(body.jobIds).map(async (id) => {
      const job = await this.queue.getJob(id);
      if (!job || await job.isCompleted() || await job.isFailed()) return;
      // First the Writer: the job may start between a look at its state and its removal.
      const response = await fetch(`${this.env.WRITER_URL}/images/requests/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        headers: { 'x-internal-key': this.env.API_KEY },
        signal: AbortSignal.timeout(30000),
      }).catch(() => null);
      if (!response?.ok) throw new BadGatewayException('Chưa hủy được, hãy thử lại');
      // A job being drawn is locked and stays until the Writer answers.
      await job.remove().catch(() => undefined);
    }));
    return { cancelled: true };
  }

  private ids(value: unknown): string[] {
    if (!Array.isArray(value) || value.length === 0 || value.length > 20 ||
        value.some((id) => typeof id !== 'string' || id.length === 0)) {
      throw new BadRequestException('Danh sách tác vụ ảnh không hợp lệ');
    }
    return value as string[];
  }

  @Post('status')
  async statuses(@Body() body: { jobIds?: unknown }) {
    return Promise.all(this.ids(body.jobIds).map(async (id) => {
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

import { InjectQueue } from '@nestjs/bullmq';
import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  GatewayTimeoutException,
  Headers,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import type { Queue } from 'bullmq';
import { ENV, type Env } from '../../core/config/env';
import { IMAGES_QUEUE } from './queue';

type ImageJobData = { prompt: string; imageId?: string };
type ImageRecord = { id: string; prompt: string; mime: string; model: string | null; createdAt: string };
type ImageList = { items: ImageRecord[]; total: number; limit: number; offset: number };

@Controller('images')
export class ImagesController {
  constructor(
    @InjectQueue(IMAGES_QUEUE) private readonly queue: Queue<ImageJobData>,
    @Inject(ENV) private readonly env: Env,
  ) {}

  @Get()
  async list(
    @Query('limit') limitText = '12',
    @Query('offset') offsetText = '0',
    @Query('q') query?: string,
  ): Promise<ImageList> {
    const limit = Number(limitText);
    const offset = Number(offsetText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('offset phải là số nguyên không âm');
    }
    const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (query?.trim()) params.set('q', query.trim());
    const response = await fetch(`${this.env.WRITER_URL}/images?${params}`, {
      headers: { 'x-internal-key': this.env.API_KEY },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new BadGatewayException('Không tải được thư viện ảnh');
    return response.json() as Promise<ImageList>;
  }

  @Get('muse-status')
  async museStatus(): Promise<{ status: string; message: string }> {
    let response: Response;
    try {
      response = await fetch(`${this.env.WRITER_URL}/images/muse-status`, {
        headers: { 'x-internal-key': this.env.API_KEY },
        signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new BadGatewayException('Không kết nối được Writer để kiểm tra Muse gateway');
    }
    if (!response.ok) throw new BadGatewayException('Writer không kiểm tra được Muse gateway');
    return response.json() as Promise<{ status: string; message: string }>;
  }

  @Post('suggestions')
  async suggest(
    @Body() body: { topic?: string },
    @Headers('x-claude-model') claudeModel?: string,
    @Headers('x-admin-password') password?: string,
  ) {
    const topic = typeof body?.topic === 'string' ? body.topic.trim() : '';
    if (topic.length < 3 || topic.length > 2000) {
      throw new BadRequestException('Nh\u1eadp ch\u1ee7 \u0111\u1ec1 ho\u1eb7c m\u00f4 t\u1ea3 t\u1eeb 3 \u0111\u1ebfn 2000 k\u00fd t\u1ef1');
    }
    let response: Response;
    try {
      response = await fetch(`${this.env.WRITER_URL}/images/suggestions`, {
        method: 'POST',
        headers: {
          'x-internal-key': this.env.API_KEY,
          'content-type': 'application/json',
          // The owner's own Claude; its password is checked when the Writer calls it.
          ...(claudeModel && password && { 'x-claude-model': claudeModel, 'x-admin-password': password }),
        },
        body: JSON.stringify({ topic }),
        signal: AbortSignal.timeout(180000),
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') {
        throw new GatewayTimeoutException('AI tạo brief và gợi ý cảnh ảnh quá lâu; hãy thử lại sau');
      }
      throw new BadGatewayException('Không kết nối được Writer để tạo brief và gợi ý cảnh ảnh');
    }
    const result = await response.json().catch(() => null) as { message?: string; detail?: string } | null;
    if (!response.ok) throw new BadGatewayException(result?.message ?? result?.detail ?? 'AI kh\u00f4ng t\u1ea1o \u0111\u01b0\u1ee3c brief v\u00e0 g\u1ee3i \u00fd c\u1ea3nh \u1ea3nh');
    return result;
  }

  @Post('jobs')
  async createJobs(@Body() body: { prompt?: string; count?: number }) {
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    const count = body?.count ?? 1;
    if (!prompt || prompt.length > 2000 || !Number.isInteger(count) || count < 1 || count > 4) {
      throw new BadRequestException('Mô tả ảnh hoặc số lượng ảnh không hợp lệ');
    }
    const jobs = await this.queue.addBulk(Array.from({ length: count }, () => ({
      name: 'generate',
      data: { prompt },
      opts: { removeOnComplete: { age: 604800 }, removeOnFail: { age: 604800 } },
    })));
    return { jobIds: jobs.map((job) => job.id!) };
  }

  @Post(':imageId/edit')
  async edit(@Param('imageId') imageId: string, @Body() body: { prompt?: string }) {
    const prompt = typeof body?.prompt === 'string' ? body.prompt.trim() : '';
    if (!/^[a-f0-9]{32}$/.test(imageId) || !prompt || prompt.length > 2000) {
      throw new BadRequestException('Ảnh hoặc yêu cầu chỉnh sửa không hợp lệ');
    }
    const job = await this.queue.add('edit', { imageId, prompt }, {
      removeOnComplete: { age: 604800 }, removeOnFail: { age: 604800 },
    });
    return { jobIds: [job.id!] };
  }

  @Get('jobs/:id')
  async status(@Param('id') id: string) {
    const job = await this.queue.getJob(id);
    if (!job) throw new NotFoundException('Không tìm thấy tác vụ tạo ảnh');
    const state = await job.getState();
    return {
      state,
      error: state === 'failed' ? job.failedReason : null,
      image: state === 'completed' ? job.returnvalue as ImageRecord : null,
      queueMs: job.processedOn && job.timestamp ? job.processedOn - job.timestamp : null,
      generationMs: job.finishedOn && job.processedOn ? job.finishedOn - job.processedOn : null,
    };
  }
}

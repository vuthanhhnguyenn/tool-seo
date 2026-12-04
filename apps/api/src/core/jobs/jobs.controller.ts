import { InjectQueue } from '@nestjs/bullmq';
import {
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Queue } from 'bullmq';
import type { CreateJobResponse, JobStatus } from '@seo/shared';
import { CurrentUser } from '../auth/current-user.decorator';
import { JobsService } from './jobs.service';
import { DEFAULT_JOB_OPTIONS, DEMO_QUEUE, type DemoJobData } from './queues';

@Controller('jobs')
export class JobsController {
  constructor(
    private readonly jobs: JobsService,
    @InjectQueue(DEMO_QUEUE) private readonly demoQueue: Queue<DemoJobData>,
  ) {}

  @Post('demo')
  async createDemo(
    @CurrentUser() startedBy: string,
  ): Promise<CreateJobResponse> {
    const jobId = randomUUID();
    await this.demoQueue.add(
      DEMO_QUEUE,
      { startedBy },
      { jobId, ...DEFAULT_JOB_OPTIONS },
    );
    return { jobId };
  }

  @Get(':id')
  async getStatus(@Param('id') id: string): Promise<JobStatus> {
    const status = await this.jobs.getStatus(id);
    if (!status) throw new NotFoundException(`Job ${id} not found`);
    return status;
  }
}

import { InjectQueue } from '@nestjs/bullmq';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ClusterEditSchema,
  CreateRunSchema,
  KeywordEditSchema,
  KeywordEditsSchema,
  RerunSchema,
  SearchRequestSchema,
  VolumeUploadSchema,
} from '@seo/shared';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { CurrentUser } from '../../core/auth/current-user.decorator';
import { parse } from '../../core/common/parse';
import { DEFAULT_JOB_OPTIONS, RESEARCH_QUEUE } from '../../core/jobs/queues';
import type { ResearchJob } from './research.processor';
import { ResearchRepo } from './research.repo';
import { ResearchService } from './research.service';
import { SerpStepService } from './serp-step.service';
import { VolumeService } from './volume.service';

@Controller('research')
export class ResearchController {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly research: ResearchService,
    private readonly searcher: SerpStepService,
    private readonly volumes: VolumeService,
    @InjectQueue(RESEARCH_QUEUE) private readonly queue: Queue<ResearchJob>,
  ) {}

  private async enqueue(data: ResearchJob) {
    const jobId = randomUUID();
    await this.queue.add(RESEARCH_QUEUE, data, {
      jobId,
      ...DEFAULT_JOB_OPTIONS,
    });
    return { jobId, runId: data.runId };
  }

  @Post('runs')
  async create(@Body() body: unknown, @CurrentUser() user: string) {
    const r = parse(CreateRunSchema, body);
    const runId = await this.repo.createRun(
      r.seeds,
      r.groupId,
      r.auto,
      user,
      r.newProduct,
    );
    return this.enqueue({ runId, step: 'collect' });
  }

  @Get('runs')
  runs() {
    return this.repo.runs();
  }

  @Get('runs/:id')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.research.detail(id);
  }

  @Get('runs/:id/quote')
  quote(@Param('id', ParseIntPipe) id: number) {
    return this.searcher.quote(id);
  }

  @Post('runs/:id/volume')
  volume(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const { file } = parse(VolumeUploadSchema, body);
    return this.research.addVolume(id, Buffer.from(file, 'base64'));
  }

  /** Paid: the web asks the user before calling this. */
  @Post('runs/:id/volume/fetch')
  fetchVolume(@Param('id', ParseIntPipe) id: number) {
    return this.volumes.fetch(id);
  }

  @Post('runs/:id/search')
  async search(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const { lookups } = parse(SearchRequestSchema, body);
    await this.searcher.approve(id, lookups);
    try {
      return await this.enqueue({ runId: id, step: 'search', lookups });
    } catch (error) {
      await this.repo.setStatus(id, 'awaiting_budget');
      throw error;
    }
  }

  @Post('runs/:id/rerun')
  async rerun(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const { step, confirm } = parse(RerunSchema, body);
    await this.research.prepareRerun(id, step, confirm);
    await this.repo.setStatus(
      id,
      step === 'filter' ? 'filtering' : 'clustering',
    );
    return this.enqueue({ runId: id, step });
  }

  @Get('clusters/:id/handoff')
  handoff(@Param('id', ParseIntPipe) id: number) {
    return this.research.handoff(id);
  }

  @Patch('keywords')
  async editKeywords(@Body() body: unknown, @CurrentUser() user: string) {
    const { edits } = parse(KeywordEditsSchema, body);
    return { edited: await this.research.editKeywords(edits, user) };
  }

  @Patch('keywords/:id')
  editKeyword(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.research.editKeyword(id, parse(KeywordEditSchema, body), user);
  }

  @Patch('clusters/:id')
  editCluster(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.research.editCluster(id, parse(ClusterEditSchema, body), user);
  }

  /** Gathers province locations from the keywords, no AI edits on hand ones. */
  @Post('runs/:id/locations')
  async locations(@Param('id', ParseIntPipe) id: number) {
    await this.research.prepareLocations(id);
    return this.enqueue({ runId: id, step: 'locations' });
  }

  /** Another search round for keywords still waiting. */
  @Post('runs/:id/reopen')
  async reopen(@Param('id', ParseIntPipe) id: number) {
    await this.searcher.reopen(id);
    return (await this.research.detail(id)).run;
  }
}

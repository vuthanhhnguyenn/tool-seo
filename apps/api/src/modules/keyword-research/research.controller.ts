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
  MapRequestSchema,
  PatchClusterTargetSchema,
  CreateRunSchema,
  KeywordEditSchema,
  KeywordEditsSchema,
  RerunSchema,
  VolumeUploadSchema,
} from '@seo/shared';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import { CurrentUser } from '../../core/auth/current-user.decorator';
import { parse } from '../../core/common/parse';
import { DEFAULT_JOB_OPTIONS, RESEARCH_QUEUE } from '../../core/jobs/queues';
import type { ResearchJob } from './research.processor';
import { MapService } from './map.service';
import { ResearchRepo } from './research.repo';
import { ResearchService } from './research.service';

@Controller('research')
export class ResearchController {
  constructor(
    private readonly repo: ResearchRepo,
    private readonly research: ResearchService,
    private readonly mapper: MapService,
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
    if (!r.force) {
      const since = new Date(
        Date.now() - 30 * 24 * 60 * 60 * 1000,
      ).toISOString();
      const similar = await this.repo.findSimilarRun(r.seeds, r.groupId, since);
      if (similar) {
        return {
          similarRunId: similar.id,
          similarCreatedAt: similar.createdAt,
        };
      }
    }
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

  @Post('runs/:id/volume')
  volume(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const { file } = parse(VolumeUploadSchema, body);
    return this.research.addVolume(id, Buffer.from(file, 'base64'));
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

  /** Places the words that have no cluster; existing clusters are left as they are. */
  @Post('runs/:id/assign')
  async assign(@Param('id', ParseIntPipe) id: number) {
    await this.research.prepareAssign(id);
    return this.enqueue({ runId: id, step: 'assign' });
  }

  /** One AI pass that gives every cluster a target page; hand edits are kept unless overwrite is asked. */
  @Post('runs/:id/map')
  map(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.mapper.run(id, parse(MapRequestSchema, body ?? {}).overwriteEdited);
  }

  @Patch('clusters/:id/target')
  async editTarget(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    await this.mapper.edit(id, parse(PatchClusterTargetSchema, body).target, user);
    return { ok: true };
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
}

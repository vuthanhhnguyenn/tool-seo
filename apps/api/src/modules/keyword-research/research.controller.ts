import { InjectQueue } from '@nestjs/bullmq';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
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
import { runModelsForJob } from '../../core/llm/run-models';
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
    await this.queue.add(
      RESEARCH_QUEUE,
      { ...data, ...runModelsForJob() },
      {
        jobId,
        ...DEFAULT_JOB_OPTIONS,
      },
    );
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
  runs(
    @Query('limit') limitText?: string,
    @Query('offset') offsetText?: string,
    @Query('status') status?: string,
    @Query('q') query?: string,
    @Query('groupIds') groupIdsText?: string,
  ) {
    if (
      limitText === undefined &&
      offsetText === undefined &&
      status === undefined &&
      query === undefined &&
      groupIdsText === undefined
    ) {
      return this.repo.runs();
    }
    limitText ??= '20';
    offsetText ??= '0';
    const limit = Number(limitText);
    const offset = Number(offsetText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
    }
    if (!Number.isInteger(offset) || offset < 0) {
      throw new BadRequestException('offset phải là số nguyên không âm');
    }
    if (
      status &&
      !['all', 'done', 'busy', 'awaiting_budget', 'failed'].includes(status)
    ) {
      throw new BadRequestException('status không hợp lệ');
    }
    const groupIds = (groupIdsText ?? '')
      .split(',')
      .map(Number)
      .filter((id) => Number.isInteger(id) && id > 0);
    return this.repo
      .runsPage(limit, offset, status, query, groupIds)
      .then((result) => ({
        ...result,
        limit,
        offset,
      }));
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

  @Post('runs/:id/resume')
  async resume(@Param('id', ParseIntPipe) id: number) {
    return this.enqueue({
      runId: id,
      step: await this.research.prepareResume(id),
    });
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
    return this.mapper.run(
      id,
      parse(MapRequestSchema, body ?? {}).overwriteEdited,
    );
  }

  @Patch('clusters/:id/target')
  async editTarget(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    await this.mapper.edit(
      id,
      parse(PatchClusterTargetSchema, body).target,
      user,
    );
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

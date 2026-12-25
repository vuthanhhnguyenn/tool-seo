import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import type { Queue } from 'bullmq';
import { randomUUID } from 'node:crypto';
import {
  AddCompetitorDomainSchema,
  AddManualCandidatesResultSchema,
  AddManualCandidatesSchema,
  AiEditReferenceOutlineSchema,
  CandidateBulkDecisionSchema,
  CandidateEditSchema,
  CandidateListQuerySchema,
  CompetitorDomainKeywordSchema,
  CompetitorPageSchema,
  CompetitorRunsResponseSchema,
  CreateCompetitorRunSchema,
  CreateDirectCompetitorRunSchema,
  PageClassificationEditSchema,
  RerunCompetitorAnalysisSchema,
  ReviewEstimateSchema,
  ReviewStartedSchema,
  SelectCompetitorPagesSchema,
  SerpDiscoveryItemSchema,
  StartReviewSchema,
  UpdateReferenceOutlineOptionSchema,
  UpdateSemanticKeywordsSchema,
  type CreateJobResponse,
} from '@seo/shared';
import { CurrentUser } from '../../core/auth/current-user.decorator';
import { parse } from '../../core/common/parse';
import { COMPETITOR_QUEUE, DEFAULT_JOB_OPTIONS } from '../../core/jobs/queues';
import { CandidateService } from './candidate.service';
import { ComparisonService } from './comparison.service';
import type { CompetitorJob } from './competitor.processor';
import { CompetitorRepo } from './competitor.repo';
import { CompetitorService } from './competitor.service';
import { DomainKeywordsService } from './domain-keywords.service';
import { runModelsForJob } from '../../core/llm/run-models';
import { InsightService } from './insight.service';
import { MultiAiReviewService } from './multi-ai-review.service';
import { ReferenceOutlineService } from './reference-outline.service';
import { SemanticKeywordsService } from './semantic-keywords.service';

@Controller('competitors')
export class CompetitorController {
  constructor(
    private readonly service: CompetitorService,
    @InjectQueue(COMPETITOR_QUEUE) private readonly queue: Queue<CompetitorJob>,
    private readonly comparison: ComparisonService,
    private readonly insight: InsightService,
    private readonly domainKeywords: DomainKeywordsService,
    private readonly candidateService: CandidateService,
    private readonly multiAiReview: MultiAiReviewService,
    private readonly repo: CompetitorRepo,
    private readonly referenceOutline: ReferenceOutlineService,
    private readonly semanticKeywords: SemanticKeywordsService,
  ) {}

  @Post('runs')
  create(@Body() body: unknown, @CurrentUser() user: string) {
    return this.service.create(parse(CreateCompetitorRunSchema, body), user);
  }

  @Post('runs/direct')
  createDirect(@Body() body: unknown, @CurrentUser() user: string) {
    return this.service.createDirect(
      parse(CreateDirectCompetitorRunSchema, body),
      user,
    );
  }

  @Get('runs')
  async runs(
    @Query('limit') limitText = '20',
    @Query('offset') offsetText = '0',
    @Query('q') query?: string,
  ) {
    const limit = Number(limitText);
    const offset = Number(offsetText);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new BadRequestException('limit phải là số nguyên từ 1 đến 100');
    if (!Number.isInteger(offset) || offset < 0)
      throw new BadRequestException('offset phải là số nguyên không âm');
    return CompetitorRunsResponseSchema.parse(
      await this.service.runsPage(limit, offset, query),
    );
  }

  @Post('runs/:id/serp')
  async discover(@Param('id', ParseIntPipe) id: number) {
    const previous = await this.service.detail(id);
    await this.service.beginSerp(id);

    const jobId = randomUUID();
    try {
      await this.queue.add(
        COMPETITOR_QUEUE,
        { runId: id, step: 'serp', ...runModelsForJob() },
        {
          jobId,
          ...DEFAULT_JOB_OPTIONS,
          attempts: 3,
          backoff: { type: 'fixed', delay: 1000 },
        },
      );
    } catch (error) {
      await this.service.restoreStatus(id, previous.status);
      throw error;
    }
    return { jobId, runId: id } satisfies CreateJobResponse & { runId: number };
  }

  @Post('runs/:id/domain-keywords')
  async discoverDomainKeywords(@Param('id', ParseIntPipe) id: number) {
    const previousStatus = await this.service.beginDomainKeywords(id);
    const jobId = randomUUID();
    try {
      await this.queue.add(
        COMPETITOR_QUEUE,
        { runId: id, step: 'domain', ...runModelsForJob() },
        {
          jobId,
          ...DEFAULT_JOB_OPTIONS,
          attempts: 1,
        },
      );
    } catch (error) {
      await this.service.restoreStatus(id, previousStatus);
      throw error;
    }
    return { jobId } satisfies CreateJobResponse;
  }

  @Post('runs/:id/domains')
  async addCompetitorDomain(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    const run = await this.service.detail(id);
    if (
      run.status === 'serp_loading' ||
      run.status === 'sitemap_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    ) {
      throw new ConflictException('Lượt đối thủ đang được xử lý');
    }
    const { domain } = parse(AddCompetitorDomainSchema, body);
    const jobId = randomUUID();
    await this.queue.add(
      COMPETITOR_QUEUE,
      { runId: id, step: 'add_domain', domain, ...runModelsForJob() },
      {
        jobId,
        ...DEFAULT_JOB_OPTIONS,
        attempts: 1,
      },
    );
    return { jobId } satisfies CreateJobResponse;
  }

  @Post('runs/:id/select')
  async select(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    const run = await this.service.selectPages(
      id,
      parse(SelectCompetitorPagesSchema, body),
    );
    const jobId = randomUUID();
    await this.queue.add(
      COMPETITOR_QUEUE,
      { runId: id, step: 'selection', ...runModelsForJob() },
      {
        jobId,
        ...DEFAULT_JOB_OPTIONS,
        attempts: 3,
        backoff: { type: 'fixed', delay: 1000 },
      },
    );
    return { run, jobId } satisfies {
      run: typeof run;
      jobId: string;
    };
  }

  @Get('runs/:id')
  detail(@Param('id', ParseIntPipe) id: number) {
    return this.service.detail(id);
  }

  @Delete('runs/:id')
  deleteRun(@Param('id', ParseIntPipe) id: number) {
    return this.service.deleteRun(id);
  }

  @Get('runs/:id/report')
  report(@Param('id', ParseIntPipe) id: number) {
    return this.service.reportDetail(id);
  }

  @Get('runs/:id/serp')
  async serp(@Param('id', ParseIntPipe) id: number) {
    return SerpDiscoveryItemSchema.array().parse(await this.service.serp(id));
  }

  @Get('runs/:id/domain-keywords')
  async domainKeywordsResult(@Param('id', ParseIntPipe) id: number) {
    return CompetitorDomainKeywordSchema.array().parse(
      await this.service.domainKeywords(id),
    );
  }

  @Get('runs/:id/competitors')
  async competitors(@Param('id', ParseIntPipe) id: number) {
    const run = await this.service.detail(id);
    const selected = new Set(run.selectedUrls);
    return CompetitorPageSchema.array().parse(
      (await this.service.pages(id)).filter((page) => selected.has(page.url)),
    );
  }

  @Get('runs/:id/pages')
  async pages(@Param('id', ParseIntPipe) id: number) {
    return CompetitorPageSchema.array().parse(await this.service.pages(id));
  }

  @Post('runs/:id/comparison')
  calculateComparison(@Param('id', ParseIntPipe) id: number) {
    return this.comparison.compare(id);
  }

  @Get('runs/:id/comparison')
  comparisonResult(@Param('id', ParseIntPipe) id: number) {
    return this.comparison.get(id);
  }

  @Post('runs/:id/insights')
  generateInsights(@Param('id', ParseIntPipe) id: number) {
    return this.insight.generate(id);
  }

  @Get('runs/:id/insights')
  insightResult(@Param('id', ParseIntPipe) id: number) {
    return this.insight.get(id);
  }

  @Post('runs/:id/rerun')
  rerun(@Param('id', ParseIntPipe) id: number, @Body() body: unknown) {
    return this.service.rerun(id, parse(RerunCompetitorAnalysisSchema, body));
  }

  @Get('runs/:id/handoff')
  handoff(@Param('id', ParseIntPipe) id: number) {
    return this.service.outlineHandoff(id);
  }

  // --- New keyword discovery, multi-AI review & approval endpoints ---

  @Get('runs/:id/workspace')
  workspace(@Param('id', ParseIntPipe) id: number) {
    return this.service.workspace(id);
  }

  @Patch('pages/:pageId/classification')
  editClassification(
    @Param('pageId', ParseIntPipe) pageId: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.service.editClassification(
      pageId,
      parse(PageClassificationEditSchema, body),
      user,
    );
  }

  @Get('runs/:id/candidates')
  candidates(
    @Param('id', ParseIntPipe) id: number,
    @Query() query: Record<string, unknown>,
  ) {
    return this.service.listCandidates(
      id,
      parse(CandidateListQuerySchema, query),
    );
  }

  @Post('runs/:id/candidates/extract')
  async extractCandidates(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() _user: string,
  ) {
    void _user;
    const extracted = await this.candidateService.extractForRun(id);
    return { runId: id, extracted };
  }

  @Post('runs/:id/candidates/enrich-volume')
  enrichCandidateVolumes(@Param('id', ParseIntPipe) id: number) {
    return this.candidateService.enrichFreeVolumes(id);
  }

  @Post('runs/:id/candidates/manual')
  async addManualCandidates(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return AddManualCandidatesResultSchema.parse(
      await this.candidateService.addManual(
        id,
        parse(AddManualCandidatesSchema, body),
        user,
      ),
    );
  }

  @Patch('candidates/:id')
  editCandidate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.service.editCandidate(
      id,
      parse(CandidateEditSchema, body),
      user,
    );
  }

  @Post('runs/:id/candidates/bulk-decision')
  bulkDecision(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    return this.service.bulkDecision(
      id,
      parse(CandidateBulkDecisionSchema, body),
      user,
    );
  }

  @Get('runs/:id/review-estimate')
  async reviewEstimate(@Param('id', ParseIntPipe) id: number) {
    return ReviewEstimateSchema.parse(await this.multiAiReview.estimate(id));
  }

  @Post('runs/:id/reviews')
  async startReview(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
    @CurrentUser() user: string,
  ) {
    parse(StartReviewSchema, body);
    const estimate = await this.multiAiReview.estimate(id);
    if (estimate.providers.length === 0)
      throw new BadRequestException(estimate.warning);
    if (estimate.candidateCount === 0)
      throw new BadRequestException(
        'Chưa có từ khóa ứng viên nào để AI đánh giá',
      );
    const active = await this.repo.activeReviewRound(id);
    if (active)
      throw new ConflictException('Đang có lượt đánh giá AI chạy cho run này');

    const round = await this.repo.createReviewRound({
      runId: id,
      providers: estimate.providers,
      candidateCount: estimate.candidateCount,
      plannedCalls: estimate.plannedCalls,
      startedBy: user,
    });
    const jobId = randomUUID();
    try {
      await this.queue.add(
        COMPETITOR_QUEUE,
        { runId: id, step: 'review', roundId: round.id, ...runModelsForJob() },
        {
          jobId,
          ...DEFAULT_JOB_OPTIONS,
          attempts: 1,
        },
      );
    } catch (error) {
      await this.repo.finishReviewRound(
        round.id,
        'failed',
        error instanceof Error
          ? error.message
          : 'Không thể xếp hàng job review',
      );
      throw error;
    }
    return ReviewStartedSchema.parse({ jobId, round });
  }

  @Get('runs/:id/reviews/latest')
  async latestReview(@Param('id', ParseIntPipe) id: number) {
    await this.service.detail(id);
    return this.repo.latestReviewRound(id);
  }

  @Get('runs/:id/approved-keywords')
  approvedKeywords(@Param('id', ParseIntPipe) id: number) {
    return this.service.approvedKeywordsHandoff(id);
  }

  @Get('runs/:id/reference-outline')
  async getReferenceOutline(@Param('id', ParseIntPipe) id: number) {
    await this.service.detail(id);
    return this.repo.referenceOutline(id);
  }

  @Post('runs/:id/reference-outline')
  async generateReferenceOutline(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() _user: string,
  ) {
    void _user;
    await this.service.detail(id);
    if ((await this.repo.candidates(id)).length === 0)
      throw new BadRequestException(
        'Chưa có từ khóa ứng viên để tổng hợp dàn ý tham khảo',
      );
    const jobId = randomUUID();
    await this.queue.add(
      COMPETITOR_QUEUE,
      { runId: id, step: 'outline', ...runModelsForJob() },
      {
        jobId,
        ...DEFAULT_JOB_OPTIONS,
        attempts: 1,
      },
    );
    return { jobId } satisfies CreateJobResponse;
  }

  @Patch('runs/:id/reference-outline')
  updateReferenceOutline(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.referenceOutline.updateOption(
      id,
      parse(UpdateReferenceOutlineOptionSchema, body),
    );
  }

  @Post('runs/:id/reference-outline/ai-edit')
  aiEditReferenceOutline(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.referenceOutline.aiEditItem(
      id,
      parse(AiEditReferenceOutlineSchema, body),
    );
  }

  @Get('runs/:id/reading')
  async getReading(@Param('id', ParseIntPipe) id: number) {
    await this.service.detail(id);
    return this.repo.reading(id);
  }

  /** Reads the ranking pages again, or for the first time on a run made before this step existed. */
  @Post('runs/:id/reading')
  async readTopPages(@Param('id', ParseIntPipe) id: number) {
    await this.service.detail(id);
    if ((await this.repo.pages(id)).length === 0)
      throw new BadRequestException('Lượt này chưa có trang nào để đọc');
    const jobId = randomUUID();
    await this.queue.add(
      COMPETITOR_QUEUE,
      { runId: id, step: 'reading', ...runModelsForJob() },
      { jobId, ...DEFAULT_JOB_OPTIONS, attempts: 1 },
    );
    return { jobId } satisfies CreateJobResponse;
  }

  @Get('runs/:id/semantic-keywords')
  getSemanticKeywords(@Param('id', ParseIntPipe) id: number) {
    return this.semanticKeywords.getOrExtractLsi(id);
  }

  @Post('runs/:id/semantic-keywords/generate')
  generateSemanticKeywords(@Param('id', ParseIntPipe) id: number) {
    return this.semanticKeywords.generateSemantic(id);
  }

  @Patch('runs/:id/semantic-keywords')
  updateSemanticKeywords(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    return this.semanticKeywords.update(
      id,
      parse(UpdateSemanticKeywordsSchema, body),
    );
  }
}

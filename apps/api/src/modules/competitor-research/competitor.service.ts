import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import {
  ApprovedKeywordHandoffSchema,
  CandidateListSchema,
  CompetitorComparisonSchema,
  CompetitorDomainKeywordSchema,
  CompetitorInsightDtoSchema,
  CompetitorOutlineHandoffSchema,
  CompetitorPageSchema,
  CompetitorReportDetailSchema,
  CompetitorRunSchema,
  CompetitorSectionSchema,
  CompetitorWorkspaceSchema,
  KeywordCandidateSchema,
  PageClassificationSchema,
  SerpDiscoverySchema,
  effective,
  type ApprovedKeywordHandoff,
  type CandidateBulkDecision,
  type CandidateEdit,
  type CandidateList,
  type CandidateListQuery,
  type CompetitorRunDto,
  type CompetitorWorkspace,
  type CreateCompetitorRun,
  type CreateDirectCompetitorRun,
  type Editable,
  type KeywordCandidateDto,
  type PageClassificationDto,
  type PageClassificationEdit,
  type RerunCompetitorAnalysis,
  type SelectCompetitorPages,
  type SerpDiscovery,
} from '@seo/shared';
import { CompetitorRepo, type CompetitorRunRow } from './competitor.repo';
import { HandoffClient } from './handoff.client';
import { SerpDiscoveryService } from './serp-discovery.service';
import { normalizeUrl } from '../../core/search/url';
import { normalizeCompetitorDomain } from './domain-keywords.service';

function applyEdit<T>(
  field: Editable<T>,
  value: T | undefined,
  reset: boolean,
  user: string,
): Editable<T> {
  if (reset) return { ...field, edited: null, editedBy: null, editedAt: null };
  if (value === undefined) return field;
  return {
    ...field,
    edited: value,
    editedBy: user,
    editedAt: new Date().toISOString(),
  };
}

function toDto(row: CompetitorRunRow): CompetitorRunDto {
  return CompetitorRunSchema.parse({
    id: row.id,
    clusterId: row.clusterId,
    researchMode: row.researchMode,
    clusterName: row.clusterName,
    intent: row.intent,
    focusKeyword: row.focusKeyword,
    secondaryKeywords: row.secondaryKeywords,
    status: row.status,
    selectedUrls: row.selectedUrls,
    notes: row.notes,
    error: row.error,
    startedBy: row.startedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

@Injectable()
export class CompetitorService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly handoff: HandoffClient,
    private readonly discovery: SerpDiscoveryService,
  ) {}

  async create(
    input: CreateCompetitorRun,
    startedBy: string,
  ): Promise<CompetitorRunDto> {
    if (input.selectedUrls.length > 0)
      throw new BadRequestException(
        'Chưa thể chọn trang đối thủ trước khi lấy SERP',
      );
    const handoff = await this.handoff.get(input.clusterId);

    const row = this.repo.createRun({
      clusterId: input.clusterId,
      clusterName: handoff.name,
      intent: handoff.intent,
      focusKeyword: handoff.focusKeyword,
      secondaryKeywords: handoff.secondaryKeywords,
      status: input.selectedUrls.length > 0 ? 'queued' : 'awaiting_selection',
      selectedUrls: input.selectedUrls,
      startedBy,
    });
    return toDto(row);
  }

  createDirect(
    input: CreateDirectCompetitorRun,
    startedBy: string,
  ): CompetitorRunDto {
    const selectedUrls: string[] = [];
    const query =
      input.mode === 'domain'
        ? normalizeCompetitorDomain(input.query)
        : input.query;

    const row = this.repo.createRun({
      clusterId: null,
      researchMode: input.mode,
      clusterName: query,
      intent: null,
      focusKeyword: query,
      secondaryKeywords: [],
      status: 'awaiting_selection',
      selectedUrls,
      startedBy,
    });
    return toDto(row);
  }

  beginSerp(id: number): CompetitorRunDto {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode === 'domain')
      throw new BadRequestException(
        'Nghiên cứu domain sử dụng Ranked Keywords, không dùng SERP theo từ khóa',
      );
    if (
      run.status === 'serp_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');
    return toDto(this.repo.setStatus(id, 'serp_loading')!);
  }

  beginDomainKeywords(id: number): CompetitorRunRow['status'] {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode !== 'domain')
      throw new BadRequestException(
        'Run này không phải nghiên cứu theo domain',
      );
    if (
      run.status === 'serp_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');

    this.repo.setStatus(id, 'domain_loading');
    return run.status;
  }

  runs(): CompetitorRunDto[] {
    return this.repo.runs().map(toDto);
  }

  detail(id: number): CompetitorRunDto {
    const row = this.repo.run(id);
    if (!row) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return toDto(row);
  }

  runsPage(limit: number, offset: number) {
    const result = this.repo.runsPage(limit, offset);
    return {
      items: result.items.map(toDto),
      total: result.total,
      limit,
      offset,
    };
  }

  serp(id: number) {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return this.repo
      .pages(id)
      .map((page) => ({
        url: page.url,
        normalizedUrl: normalizeUrl(page.url),
        domain: page.domain,
        title: page.title ?? '',
        snippet: page.snippet ?? '',
        position: page.position ?? 0,
      }))
      .filter((item) => item.position > 0);
  }

  pages(id: number) {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return this.repo.pages(id).map((page) =>
      CompetitorPageSchema.parse({
        ...page,
        metaDescription: page.metaDescription,
      }),
    );
  }

  domainKeywords(id: number) {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return this.repo
      .domainKeywords(id)
      .map((item) => CompetitorDomainKeywordSchema.parse(item));
  }

  reportDetail(id: number) {
    const run = this.detail(id);
    const pages = this.repo
      .pages(id)
      .map((page) => CompetitorPageSchema.parse({ ...page }));
    const sections = this.repo
      .sections(id)
      .map((section) => CompetitorSectionSchema.parse(section));
    const comparisonRow = this.repo.comparison(id);
    const comparison = comparisonRow
      ? CompetitorComparisonSchema.parse(comparisonRow.result)
      : null;
    const insightRow = this.repo.insight(id);
    const insight = insightRow
      ? CompetitorInsightDtoSchema.parse({
          id: insightRow.id,
          runId: insightRow.runId,
          ai: insightRow.ai,
          aiReason: insightRow.aiReason,
          edited: insightRow.edited,
          editedBy: insightRow.editedBy,
          editedAt: insightRow.editedAt,
          promptVersion: insightRow.promptVersion,
          model: insightRow.model,
          createdAt: insightRow.createdAt,
          updatedAt: insightRow.updatedAt,
        })
      : null;
    return CompetitorReportDetailSchema.parse({
      run,
      serpResults: this.serp(id),
      domainKeywords: this.domainKeywords(id),
      pages,
      sections,
      comparison,
      insight,
    });
  }

  outlineHandoff(id: number) {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    const comparisonRow = this.repo.comparison(id);
    const insightRow = this.repo.insight(id);
    if (!comparisonRow && !insightRow)
      throw new ConflictException(
        'Run chưa có comparison hoặc AI insight để tạo handoff',
      );

    const comparison = comparisonRow
      ? CompetitorComparisonSchema.parse(comparisonRow.result)
      : null;
    const insight = insightRow
      ? CompetitorInsightDtoSchema.parse({
          id: insightRow.id,
          runId: insightRow.runId,
          ai: insightRow.ai,
          aiReason: insightRow.aiReason,
          edited: insightRow.edited,
          editedBy: insightRow.editedBy,
          editedAt: insightRow.editedAt,
          promptVersion: insightRow.promptVersion,
          model: insightRow.model,
          createdAt: insightRow.createdAt,
          updatedAt: insightRow.updatedAt,
        })
      : null;
    const effectiveInsight = insight?.edited ?? insight?.ai;
    const sources = this.repo
      .pages(id)
      .filter((page) => !page.crawlError)
      .map((page) => ({ url: page.url, title: page.title }));
    return CompetitorOutlineHandoffSchema.parse({
      clusterId: run.clusterId,
      clusterName: run.clusterName,
      intent: run.intent,
      focusKeyword: run.focusKeyword,
      secondaryKeywords: run.secondaryKeywords,
      mandatoryTopics:
        effectiveInsight?.mandatoryTopics ??
        comparison?.topics.map((topic) => topic.topic) ??
        [],
      missingTopics:
        effectiveInsight?.missingTopics ??
        comparison?.contentGaps.map((gap) => gap.topic) ??
        [],
      opportunities: effectiveInsight?.opportunities ?? [],
      suggestedH2H3: effectiveInsight?.suggestedStructure ?? [],
      evidenceUrls:
        effectiveInsight?.evidenceUrls ?? sources.map((source) => source.url),
      priorities: effectiveInsight?.priorities ?? [],
      sources,
    });
  }

  rerun(id: number, input: RerunCompetitorAnalysis) {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (
      run.status === 'serp_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');
    const lost = this.repo.lostEditableData(id);
    if (lost > 0 && !input.confirm)
      throw new ConflictException({
        code: 'EDITED_DATA_WOULD_BE_LOST',
        message: `Chạy lại sẽ mất ${lost} insight đã chỉnh sửa`,
        lostEditableData: lost,
      });
    this.repo.prepareRerun(id);
    return this.detail(id);
  }

  restoreStatus(
    id: number,
    status: CompetitorRunRow['status'],
  ): CompetitorRunDto {
    const row = this.repo.setStatus(id, status);
    if (!row) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return toDto(row);
  }

  discover(id: number): Promise<SerpDiscovery> {
    return this.discovery
      .discover(id)
      .then((result) => SerpDiscoverySchema.parse(result));
  }

  selectPages(id: number, input: SelectCompetitorPages): CompetitorRunDto {
    const run = this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode === 'domain')
      throw new BadRequestException(
        'Run domain trả về keyword và URL đang xếp hạng; không chọn SERP pages ở đây',
      );
    if (run.status === 'crawling' || run.status === 'analyzing')
      throw new ConflictException('Lượt đối thủ đang được phân tích');
    if (run.status === 'queued')
      throw new ConflictException('Đã có job chọn trang đang chờ xử lý');

    const available = new Set(this.repo.serpUrls(id));
    const missing = input.urls.filter((url) => !available.has(url));
    if (missing.length > 0)
      throw new BadRequestException(
        `URL không thuộc kết quả SERP của lượt này: ${missing.join(', ')}`,
      );

    const unique = [...new Set(input.urls)];
    if (unique.length !== input.urls.length)
      throw new BadRequestException('Danh sách URL bị trùng');

    return toDto(this.repo.setSelectedUrls(id, unique)!);
  }

  workspace(id: number): CompetitorWorkspace {
    const run = this.detail(id);
    const pages = this.repo
      .pages(id)
      .map((page) => CompetitorPageSchema.parse({ ...page }));
    const sections = this.repo
      .sections(id)
      .map((section) => CompetitorSectionSchema.parse(section));
    const classifications = this.repo
      .classifications(id)
      .map((cls) => PageClassificationSchema.parse(cls));
    const latestRound = this.repo.latestReviewRound(id);
    const candidates = this.repo.candidates(id);

    const approved = candidates.filter(
      (c) => effective(c.decision) === 'approved',
    ).length;
    const rejected = candidates.filter(
      (c) => effective(c.decision) === 'rejected',
    ).length;
    const needsReview = candidates.filter(
      (c) =>
        effective(c.decision) === 'pending' &&
        (c.consensus?.needsReview ?? false),
    ).length;
    const unreviewed = candidates.filter((c) => c.consensus === null).length;

    return CompetitorWorkspaceSchema.parse({
      run,
      serpResults: this.serp(id),
      domainKeywords: this.domainKeywords(id),
      pages,
      sections,
      classifications,
      latestRound,
      referenceOutline: this.repo.referenceOutline(id),
      candidateStats: {
        total: candidates.length,
        approved,
        rejected,
        needsReview,
        unreviewed,
      },
    });
  }

  editClassification(
    pageId: number,
    edit: PageClassificationEdit,
    user: string,
  ): PageClassificationDto {
    const existing = this.repo.classificationByPageId(pageId);
    if (!existing)
      throw new NotFoundException(`Chưa có phân loại cho trang ${pageId}`);
    const reset = edit.reset ?? false;
    const updated = this.repo.updateClassification(pageId, {
      kind: applyEdit(existing.kind, edit.kind, reset, user),
      intent: applyEdit(existing.intent, edit.intent, reset, user),
    });
    return PageClassificationSchema.parse(updated);
  }

  listCandidates(runId: number, query: CandidateListQuery): CandidateList {
    this.detail(runId);
    const latestRound = this.repo.latestReviewRound(runId);
    const all = this.repo.candidates(runId);

    const filtered = all.filter((c) => {
      if (query.decision && effective(c.decision) !== query.decision)
        return false;
      if (query.label) {
        if (query.label === 'unreviewed') {
          if (c.consensus !== null) return false;
        } else if (c.consensus?.label !== query.label) {
          return false;
        }
      }
      if (query.needsReview !== undefined) {
        const flag = c.consensus?.needsReview ?? false;
        if (String(flag) !== query.needsReview) return false;
      }
      return true;
    });

    // Sort: approved/pending by consensus score desc, then evidence count desc
    filtered.sort((a, b) => {
      const sa = a.consensus?.score ?? -1;
      const sb = b.consensus?.score ?? -1;
      if (sb !== sa) return sb - sa;
      if (b.evidence.length !== a.evidence.length)
        return b.evidence.length - a.evidence.length;
      return a.id - b.id;
    });

    const slice = filtered.slice(query.offset, query.offset + query.limit);
    const reviewsMap = this.repo.reviewsForCandidates(
      slice.map((c) => c.id),
      latestRound?.id,
    );

    return CandidateListSchema.parse({
      items: slice.map((c) => ({
        ...c,
        reviews: reviewsMap.get(c.id) ?? [],
      })),
      total: filtered.length,
      limit: query.limit,
      offset: query.offset,
    });
  }

  editCandidate(
    id: number,
    edit: CandidateEdit,
    user: string,
  ): KeywordCandidateDto {
    const existing = this.repo.candidateById(id);
    if (!existing)
      throw new NotFoundException(`Không có từ khóa ứng viên ${id}`);
    const reset = edit.reset ?? false;
    const updated = this.repo.updateCandidate(id, {
      keyword: applyEdit(existing.keyword, edit.keyword, reset, user),
      intent: applyEdit(existing.intent, edit.intent, reset, user),
      contentType: applyEdit(
        existing.contentType,
        edit.contentType,
        reset,
        user,
      ),
      decision: applyEdit(existing.decision, edit.decision, reset, user),
    })!;
    const latestRound = this.repo.latestReviewRound(updated.runId);
    const reviews =
      this.repo
        .reviewsForCandidates([updated.id], latestRound?.id)
        .get(updated.id) ?? [];
    return KeywordCandidateSchema.parse({ ...updated, reviews });
  }

  bulkDecision(
    runId: number,
    input: CandidateBulkDecision,
    user: string,
  ): { updated: number } {
    this.detail(runId);
    const byId = new Map(this.repo.candidates(runId).map((c) => [c.id, c]));
    const missing = input.ids.filter((id) => !byId.has(id));
    if (missing.length > 0)
      throw new BadRequestException(
        `Từ khóa không thuộc lượt chạy ${runId}: ${missing.join(', ')}`,
      );
    for (const id of input.ids) {
      const existing = byId.get(id)!;
      this.repo.updateCandidate(id, {
        decision: applyEdit(existing.decision, input.decision, false, user),
      });
    }
    return { updated: input.ids.length };
  }

  /** Strictly returns only user-approved keywords + traceable evidence/metrics for future outline step. */
  approvedKeywordsHandoff(runId: number): ApprovedKeywordHandoff {
    const run = this.detail(runId);
    const approved = this.repo
      .candidates(runId)
      .filter((c) => effective(c.decision) === 'approved');

    return ApprovedKeywordHandoffSchema.parse({
      runId: run.id,
      seedKeyword: run.focusKeyword,
      researchMode: run.researchMode,
      generatedAt: new Date().toISOString(),
      keywords: approved.map((c) => ({
        candidateId: c.id,
        keyword: effective(c.keyword),
        normalizedKey: c.normalizedKey,
        intent: effective(c.intent),
        contentType: effective(c.contentType),
        label: c.consensus?.label ?? null,
        score: c.consensus?.score ?? null,
        consensusState: c.consensus?.state ?? 'none',
        approvedBy: c.decision.editedBy ?? run.startedBy,
        approvedAt: c.decision.editedAt ?? c.updatedAt,
        evidence: c.evidence,
        metrics: c.metrics,
      })),
    });
  }
}

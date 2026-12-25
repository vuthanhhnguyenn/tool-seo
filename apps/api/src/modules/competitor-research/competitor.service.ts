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
  CompetitorDomainSchema,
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
import { sharedTopics } from './shared-topics';
import { HandoffClient } from './handoff.client';
import { SerpDiscoveryService } from './serp-discovery.service';
import { normalizeUrl } from '../../core/search/url';
import { normalizeCompetitorDomain } from './domain-keywords.service';
import { normalizeLsiKey } from './lsi-extractor';
import { resolveRunTopicKeyword } from './run-topic';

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

    const row = await this.repo.createRun({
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

  async createDirect(
    input: CreateDirectCompetitorRun,
    startedBy: string,
  ): Promise<CompetitorRunDto> {
    const selectedUrls: string[] = [];
    const query =
      input.mode === 'domain'
        ? normalizeCompetitorDomain(input.query)
        : input.query;

    const filterKeyword =
      input.mode === 'domain' ? (input.filterKeyword?.trim() ?? '') : '';
    const clusterName =
      input.mode === 'domain' && filterKeyword
        ? `${query} · ${filterKeyword}`
        : query;

    const row = await this.repo.createRun({
      clusterId: null,
      researchMode: input.mode,
      clusterName,
      intent: null,
      focusKeyword: query,
      secondaryKeywords:
        input.mode === 'keyword'
          ? uniqueSecondary(input.secondaryKeywords, query)
          : filterKeyword
            ? [filterKeyword]
            : [],
      status: 'awaiting_selection',
      selectedUrls,
      startedBy,
    });
    return toDto(row);
  }

  async beginSerp(id: number): Promise<CompetitorRunDto> {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode === 'domain')
      throw new BadRequestException(
        'Nghiên cứu domain sử dụng Ranked Keywords, không dùng SERP theo từ khóa',
      );
    if (
      run.status === 'serp_loading' ||
      run.status === 'sitemap_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');
    return toDto((await this.repo.setStatus(id, 'serp_loading'))!);
  }

  async beginDomainKeywords(id: number): Promise<CompetitorRunRow['status']> {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode !== 'domain')
      throw new BadRequestException(
        'Run này không phải nghiên cứu theo domain',
      );
    if (
      run.status === 'serp_loading' ||
      run.status === 'sitemap_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');

    await this.repo.setStatus(id, 'sitemap_loading');
    return run.status;
  }

  async runs(): Promise<CompetitorRunDto[]> {
    return (await this.repo.runs()).map(toDto);
  }

  async detail(id: number): Promise<CompetitorRunDto> {
    const row = await this.repo.run(id);
    if (!row) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return toDto(row);
  }

  async runsPage(limit: number, offset: number, query?: string) {
    const result = await this.repo.runsPage(limit, offset, query);
    return {
      items: result.items.map(toDto),
      total: result.total,
      limit,
      offset,
    };
  }

  async serp(id: number) {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return (await this.repo.pages(id))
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

  async pages(id: number) {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return (await this.repo.pages(id)).map((page) =>
      CompetitorPageSchema.parse({
        ...page,
        metaDescription: page.metaDescription,
      }),
    );
  }

  async domainKeywords(id: number) {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return (await this.repo.domainKeywords(id)).map((item) =>
      CompetitorDomainKeywordSchema.parse(item),
    );
  }

  /** What was read in full from the top pages and foreign ones; null when the run has not read them. */
  reading(id: number) {
    return this.repo.reading(id);
  }

  async reportDetail(id: number) {
    const run = await this.detail(id);
    const pages = (await this.repo.pages(id)).map((page) =>
      CompetitorPageSchema.parse({ ...page }),
    );
    const sections = (await this.repo.sections(id)).map((section) =>
      CompetitorSectionSchema.parse(section),
    );
    const comparisonRow = await this.repo.comparison(id);
    const comparison = comparisonRow
      ? CompetitorComparisonSchema.parse(comparisonRow.result)
      : null;
    const insightRow = await this.repo.insight(id);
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
      serpResults: await this.serp(id),
      domainKeywords: await this.domainKeywords(id),
      pages,
      sections,
      comparison,
      insight,
    });
  }

  async outlineHandoff(id: number) {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    const comparisonRow = await this.repo.comparison(id);
    const insightRow = await this.repo.insight(id);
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
    const gaps = new Set(comparison?.contentGaps.map((gap) => gap.topic));
    const sources = (await this.repo.readablePages(id)).map((page) => ({
      url: page.url,
      title: page.title,
    }));
    const sourceUrls = new Set(sources.map((source) => source.url));
    const validEvidence = (urls: string[]) =>
      urls.filter((url) => sourceUrls.has(url));
    return CompetitorOutlineHandoffSchema.parse({
      clusterId: run.clusterId,
      clusterName: run.clusterName,
      intent: run.intent,
      focusKeyword: run.focusKeyword,
      secondaryKeywords: run.secondaryKeywords,
      mandatoryTopics:
        effectiveInsight?.mandatoryTopics ??
        sharedTopics(comparison?.topics ?? [], run.focusKeyword),
      missingTopics:
        effectiveInsight?.missingTopics ??
        sharedTopics(
          comparison?.topics.filter(({ topic }) => gaps.has(topic)) ?? [],
          run.focusKeyword,
        ),
      opportunities: effectiveInsight?.opportunities ?? [],
      suggestedH2H3: effectiveInsight?.suggestedStructure ?? [],
      evidenceUrls: effectiveInsight
        ? validEvidence(effectiveInsight.evidenceUrls)
        : sources.map((source) => source.url),
      priorities:
        effectiveInsight?.priorities.map((priority) => ({
          ...priority,
          evidenceUrls: validEvidence(priority.evidenceUrls),
        })) ?? [],
      sources,
    });
  }

  async rerun(id: number, input: RerunCompetitorAnalysis) {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (
      run.status === 'serp_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    )
      throw new ConflictException('Lượt đối thủ đang được xử lý');
    const lost = await this.repo.lostEditableData(id);
    if (lost > 0 && !input.confirm)
      throw new ConflictException({
        code: 'EDITED_DATA_WOULD_BE_LOST',
        message: `Chạy lại sẽ mất ${lost} insight đã chỉnh sửa`,
        lostEditableData: lost,
      });
    await this.repo.prepareRerun(id);
    return this.detail(id);
  }

  async restoreStatus(
    id: number,
    status: CompetitorRunRow['status'],
  ): Promise<CompetitorRunDto> {
    const row = await this.repo.setStatus(id, status);
    if (!row) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    return toDto(row);
  }

  discover(id: number): Promise<SerpDiscovery> {
    return this.discovery
      .discover(id)
      .then((result) => SerpDiscoverySchema.parse(result));
  }

  async selectPages(
    id: number,
    input: SelectCompetitorPages,
  ): Promise<CompetitorRunDto> {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (run.researchMode === 'domain')
      throw new BadRequestException(
        'Run domain trả về keyword và URL đang xếp hạng; không chọn SERP pages ở đây',
      );
    if (run.status === 'crawling' || run.status === 'analyzing')
      throw new ConflictException('Lượt đối thủ đang được phân tích');
    if (run.status === 'queued')
      throw new ConflictException('Đã có job chọn trang đang chờ xử lý');

    const available = new Set(await this.repo.serpUrls(id));
    const missing = input.urls.filter((url) => !available.has(url));
    if (missing.length > 0)
      throw new BadRequestException(
        `URL không thuộc kết quả SERP của lượt này: ${missing.join(', ')}`,
      );

    const unique = [...new Set(input.urls)];
    if (unique.length !== input.urls.length)
      throw new BadRequestException('Danh sách URL bị trùng');

    return toDto((await this.repo.setSelectedUrls(id, unique))!);
  }

  async workspace(id: number): Promise<CompetitorWorkspace> {
    const run = await this.detail(id);
    const pages = (await this.repo.pages(id)).map((page) =>
      CompetitorPageSchema.parse({ ...page }),
    );
    const sections = (await this.repo.sections(id)).map((section) =>
      CompetitorSectionSchema.parse(section),
    );
    const classifications = (await this.repo.classifications(id)).map((cls) =>
      PageClassificationSchema.parse(cls),
    );
    const latestRound = await this.repo.latestReviewRound(id);
    const candidates = await this.repo.candidates(id);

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

    const domains = ((await this.repo.domains?.(id)) ?? []).map((d) =>
      CompetitorDomainSchema.parse(d),
    );

    return CompetitorWorkspaceSchema.parse({
      run,
      domains,
      serpResults: await this.serp(id),
      domainKeywords: await this.domainKeywords(id),
      pages,
      sections,
      classifications,
      latestRound,
      referenceOutline: await this.repo.referenceOutline(id),
      semanticKeywords: (await this.repo.semanticKeywords?.(id)) ?? null,
      candidateStats: {
        total: candidates.length,
        approved,
        rejected,
        needsReview,
        unreviewed,
      },
    });
  }

  async editClassification(
    pageId: number,
    edit: PageClassificationEdit,
    user: string,
  ): Promise<PageClassificationDto> {
    const existing = await this.repo.classificationByPageId(pageId);
    if (!existing)
      throw new NotFoundException(`Chưa có phân loại cho trang ${pageId}`);
    const reset = edit.reset ?? false;
    const updated = await this.repo.updateClassification(pageId, {
      kind: applyEdit(existing.kind, edit.kind, reset, user),
      intent: applyEdit(existing.intent, edit.intent, reset, user),
    });
    return PageClassificationSchema.parse(updated);
  }

  async listCandidates(
    runId: number,
    query: CandidateListQuery,
  ): Promise<CandidateList> {
    await this.detail(runId);
    const latestRound = await this.repo.latestReviewRound(runId);
    const all = await this.repo.candidates(runId);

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
      if (query.domain) {
        const target = query.domain.toLowerCase().replace(/^www\./, '');
        const hasDomain = c.evidence.some(
          (e) => e.domain?.toLowerCase().replace(/^www\./, '') === target,
        );
        if (!hasDomain) return false;
      }
      return true;
    });

    // Sort: consensus score desc, then unique competitor domains desc, then evidence count desc
    filtered.sort((a, b) => {
      const sa = a.consensus?.score ?? -1;
      const sb = b.consensus?.score ?? -1;
      if (sb !== sa) return sb - sa;
      const da = new Set(a.evidence.map((e) => e.domain).filter(Boolean)).size;
      const db = new Set(b.evidence.map((e) => e.domain).filter(Boolean)).size;
      if (db !== da) return db - da;
      if (b.evidence.length !== a.evidence.length)
        return b.evidence.length - a.evidence.length;
      return a.id - b.id;
    });

    const slice = filtered.slice(query.offset, query.offset + query.limit);
    const reviewsMap = await this.repo.reviewsForCandidates(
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

  async editCandidate(
    id: number,
    edit: CandidateEdit,
    user: string,
  ): Promise<KeywordCandidateDto> {
    const existing = await this.repo.candidateById(id);
    if (!existing)
      throw new NotFoundException(`Không có từ khóa ứng viên ${id}`);
    const reset = edit.reset ?? false;
    const updated = (await this.repo.updateCandidate(id, {
      keyword: applyEdit(existing.keyword, edit.keyword, reset, user),
      intent: applyEdit(existing.intent, edit.intent, reset, user),
      contentType: applyEdit(
        existing.contentType,
        edit.contentType,
        reset,
        user,
      ),
      decision: applyEdit(existing.decision, edit.decision, reset, user),
    }))!;
    const latestRound = await this.repo.latestReviewRound(updated.runId);
    const reviews =
      (await this.repo.reviewsForCandidates([updated.id], latestRound?.id)).get(
        updated.id,
      ) ?? [];
    return KeywordCandidateSchema.parse({ ...updated, reviews });
  }

  async bulkDecision(
    runId: number,
    input: CandidateBulkDecision,
    user: string,
  ): Promise<{ updated: number }> {
    await this.detail(runId);
    const byId = new Map(
      (await this.repo.candidates(runId)).map((c) => [c.id, c]),
    );
    const missing = input.ids.filter((id) => !byId.has(id));
    if (missing.length > 0)
      throw new BadRequestException(
        `Từ khóa không thuộc lượt chạy ${runId}: ${missing.join(', ')}`,
      );
    for (const id of input.ids) {
      const existing = byId.get(id)!;
      await this.repo.updateCandidate(id, {
        decision: applyEdit(existing.decision, input.decision, false, user),
      });
    }
    return { updated: input.ids.length };
  }

  /** Strictly returns only user-approved keywords + traceable evidence/metrics for future outline step. */
  async approvedKeywordsHandoff(
    runId: number,
  ): Promise<ApprovedKeywordHandoff> {
    const run = await this.detail(runId);
    const approved = (await this.repo.candidates(runId)).filter(
      (c) => effective(c.decision) === 'approved',
    );

    return ApprovedKeywordHandoffSchema.parse({
      runId: run.id,
      seedKeyword:
        resolveRunTopicKeyword(
          run,
          approved.map((c) => effective(c.keyword)),
        ) || run.focusKeyword,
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

  async deleteRun(id: number): Promise<{ deleted: true; id: number }> {
    const run = await this.repo.run(id);
    if (!run) throw new NotFoundException(`Không có lượt đối thủ ${id}`);
    if (
      run.status === 'serp_loading' ||
      run.status === 'sitemap_loading' ||
      run.status === 'domain_loading' ||
      run.status === 'crawling' ||
      run.status === 'analyzing'
    ) {
      throw new ConflictException(
        'Lượt chạy đang được xử lý, vui lòng chờ hoàn tất trước khi xóa',
      );
    }
    await this.repo.deleteRun(id);
    return { deleted: true, id };
  }
}

/** Secondary words without the focus word and without repeats (accents and case ignored). */
function uniqueSecondary(words: string[], focus: string): string[] {
  const seen = new Set([normalizeLsiKey(focus)]);
  return words.filter((w) => {
    const key = normalizeLsiKey(w);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

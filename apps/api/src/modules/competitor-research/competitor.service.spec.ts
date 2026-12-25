import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { CompetitorRepo, CompetitorRunRow } from './competitor.repo';
import { CompetitorService } from './competitor.service';
import type { HandoffClient } from './handoff.client';
import type { SerpDiscoveryService } from './serp-discovery.service';

const NOW = '2026-12-07T00:00:00.000Z';

function editable<T>(ai: T, edited: T | null = null) {
  return {
    ai,
    aiReason: 'rule',
    edited,
    editedBy: edited === null ? null : 'tester',
    editedAt: edited === null ? null : NOW,
  };
}

function makeRunRow(
  overrides: Partial<CompetitorRunRow> = {},
): CompetitorRunRow {
  return {
    id: 1,
    clusterId: null,
    researchMode: 'keyword',
    clusterName: 'màng pe',
    intent: 'commercial',
    focusKeyword: 'màng pe',
    secondaryKeywords: ['màng pe quấn pallet'],
    status: 'done',
    selectedUrls: ['https://a.vn/mang-pe'],
    notes: [],
    error: null,
    startedBy: 'tester',
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function makePageRow(id = 10) {
  return {
    id,
    runId: 1,
    url: 'https://a.vn/mang-pe',
    domain: 'a.vn',
    position: 1,
    title: 'Màng PE',
    metaDescription: 'Mô tả màng PE',
    snippet: 'Snippet màng PE',
    h1: 'Màng PE',
    pageType: 'product' as const,
    httpStatus: 200,
    wordCount: 500,
    contentExcerpt: 'Nội dung mẫu',
    schemaTypes: ['Product'],
    crawlError: null,
    fetchedAt: NOW,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function makeCandidateRow(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    runId: 1,
    normalizedKey: `mang pe ${id}`,
    keyword: editable(`màng pe ${id}`),
    variants: [],
    intent: editable('commercial' as const),
    intentHint: 'commercial' as const,
    contentType: editable('product_page' as const),
    decision: editable('pending' as const),
    evidence: [
      {
        id: `ev-${id}`,
        source: 'serp_title' as const,
        text: 'Màng PE giá sỉ',
        url: 'https://a.vn/mang-pe',
        domain: 'a.vn',
        pageId: 10,
        pageKind: 'product' as const,
        pageIntent: 'commercial' as const,
        serpPosition: 1,
      },
    ],
    metrics: [],
    consensus: {
      state: 'consensus' as const,
      label: 'nen_viet' as const,
      score: 82,
      needsReview: false,
      reviewersOk: 3,
      reviewersTotal: 3,
      votes: { fit: 3, not_fit: 0, unsure: 0 },
      intent: 'commercial' as const,
      contentType: 'product_page' as const,
      factors: {
        productFit: 0.9,
        businessFit: 0.85,
        intentFit: 0.8,
        evidence: 0.8,
        agreement: 0.9,
      },
      explanation: ['Đủ đồng thuận'],
      computedAt: NOW,
    },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

describe('CompetitorService', () => {
  const buildDeps = () => {
    const repo = {
      createRun: jest.fn(),
      run: jest.fn(),
      runs: jest.fn(),
      runsPage: jest.fn(),
      setStatus: jest.fn(),
      pages: jest.fn(),
      readablePages: jest.fn().mockResolvedValue([]),
      sections: jest.fn(),
      domainKeywords: jest.fn(),
      comparison: jest.fn(),
      insight: jest.fn(),
      lostEditableData: jest.fn(),
      prepareRerun: jest.fn(),
      serpUrls: jest.fn(),
      setSelectedUrls: jest.fn(),
      classifications: jest.fn(),
      classificationByPageId: jest.fn(),
      updateClassification: jest.fn(),
      latestReviewRound: jest.fn(),
      candidates: jest.fn(),
      candidateById: jest.fn(),
      updateCandidate: jest.fn(),
      reviewsForCandidates: jest.fn(),
      referenceOutline: jest.fn(),
    };

    const handoff = { get: jest.fn() };
    const discovery = { discover: jest.fn() };

    return {
      repo,
      handoff,
      discovery,
      service: new CompetitorService(
        repo as unknown as CompetitorRepo,
        handoff as unknown as HandoffClient,
        discovery as unknown as SerpDiscoveryService,
      ),
    };
  };

  it('creates run from cluster handoff and rejects pre-selected URLs', async () => {
    const { service, repo, handoff } = buildDeps();
    await expect(
      service.create(
        { clusterId: 5, selectedUrls: ['https://a.vn'] },
        'tester',
      ),
    ).rejects.toThrow(BadRequestException);

    handoff.get.mockResolvedValue({
      clusterId: 5,
      name: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng pe',
      secondaryKeywords: ['màng pe giá rẻ'],
    });
    repo.createRun.mockResolvedValue(
      makeRunRow({ clusterId: 5, status: 'awaiting_selection' }),
    );

    const dto = await service.create({ clusterId: 5, selectedUrls: [] }, 'u1');
    expect(dto.clusterId).toBe(5);
    expect(repo.createRun).toHaveBeenCalledWith(
      expect.objectContaining({ clusterId: 5, startedBy: 'u1' }),
    );
  });

  it('creates direct keyword and normalized domain runs', async () => {
    const { service, repo } = buildDeps();
    repo.createRun.mockResolvedValue(
      makeRunRow({
        researchMode: 'domain',
        focusKeyword: 'hupuna.com',
        clusterName: 'hupuna.com',
        status: 'awaiting_selection',
      }),
    );

    const dto = await service.createDirect(
      {
        mode: 'domain',
        query: 'https://www.hupuna.com/san-pham',
        secondaryKeywords: [],
      },
      'u1',
    );
    expect(dto.researchMode).toBe('domain');
    expect(repo.createRun).toHaveBeenCalledWith(
      expect.objectContaining({
        researchMode: 'domain',
        focusKeyword: 'hupuna.com',
      }),
    );
  });

  it('validates mode and status transitions in beginSerp and beginDomainKeywords', async () => {
    const { service, repo } = buildDeps();

    repo.run.mockResolvedValueOnce(makeRunRow({ researchMode: 'domain' }));
    await expect(service.beginSerp(1)).rejects.toThrow(BadRequestException);

    repo.run.mockResolvedValueOnce(makeRunRow({ status: 'crawling' }));
    await expect(service.beginSerp(1)).rejects.toThrow(ConflictException);

    repo.run.mockResolvedValueOnce(makeRunRow({ researchMode: 'keyword' }));
    await expect(service.beginDomainKeywords(1)).rejects.toThrow(
      BadRequestException,
    );

    repo.run.mockResolvedValueOnce(
      makeRunRow({ researchMode: 'domain', status: 'domain_loading' }),
    );
    await expect(service.beginDomainKeywords(1)).rejects.toThrow(
      ConflictException,
    );

    repo.run.mockResolvedValueOnce(
      makeRunRow({ researchMode: 'domain', status: 'awaiting_selection' }),
    );
    repo.setStatus.mockResolvedValueOnce(
      makeRunRow({ researchMode: 'domain', status: 'domain_loading' }),
    );
    await expect(service.beginDomainKeywords(1)).resolves.toBe(
      'awaiting_selection',
    );
  });

  it('lists runs, serp, pages, domainKeywords, reportDetail and outlineHandoff', async () => {
    const { service, repo } = buildDeps();
    repo.runs.mockResolvedValue([makeRunRow()]);
    repo.runsPage.mockResolvedValue({ items: [makeRunRow()], total: 1 });
    repo.run.mockResolvedValue(makeRunRow());
    repo.pages.mockResolvedValue([makePageRow(10)]);
    repo.sections.mockResolvedValue([
      {
        id: 1,
        pageId: 10,
        tag: 'h2' as const,
        text: 'Ưu điểm',
        position: 0,
        createdAt: NOW,
      },
    ]);
    repo.domainKeywords.mockResolvedValue([
      {
        id: 1,
        runId: 1,
        keyword: 'màng pe',
        rankGroup: 2,
        rankAbsolute: 2,
        searchVolume: 1200,
        cpc: 0.5,
        url: 'https://a.vn/mang-pe',
        title: 'Màng PE giá sỉ',
        provider: 'dataforseo' as const,
        locationName: 'Vietnam',
        languageName: 'Vietnamese',
        fetchedAt: NOW,
      },
    ]);
    repo.comparison.mockResolvedValue({
      id: 1,
      runId: 1,
      result: {
        runId: 1,
        method: 'rule-based' as const,
        topics: [
          {
            topic: 'quy cách',
            normalizedTopic: 'quy cach',
            pageCount: 2,
            sourceUrls: ['https://a.vn/mang-pe', 'https://b.vn/mang-pe'],
          },
          {
            topic: 'Bảng giá sỉ',
            normalizedTopic: 'bang gia si',
            pageCount: 2,
            sourceUrls: ['https://a.vn/mang-pe', 'https://b.vn/mang-pe'],
          },
        ],
        companyCoverageStatus: 'unavailable' as const,
        companyCoverage: [],
        contentGaps: [
          {
            topic: 'Bảng giá sỉ',
            reason: 'chưa có',
            sourceUrls: ['https://a.vn/mang-pe'],
          },
        ],
        noSeoMetricsClaimed: true as const,
        computedAt: NOW,
      },
      createdAt: NOW,
    });
    repo.insight.mockResolvedValue(null);

    expect(await service.runs()).toHaveLength(1);
    expect((await service.runsPage(10, 0)).total).toBe(1);
    expect(await service.serp(1)).toHaveLength(1);
    expect(await service.pages(1)).toHaveLength(1);
    expect(await service.domainKeywords(1)).toHaveLength(1);

    const detail = await service.reportDetail(1);
    expect(detail.pages).toHaveLength(1);
    expect(detail.comparison?.topics).toHaveLength(2);

    const handoff = await service.outlineHandoff(1);
    expect(handoff.mandatoryTopics).toEqual(['quy cách', 'Bảng giá sỉ']);
    expect(handoff.missingTopics).toEqual(['Bảng giá sỉ']);

    repo.comparison.mockResolvedValueOnce(null);
    repo.insight.mockResolvedValueOnce(null);
    await expect(service.outlineHandoff(1)).rejects.toThrow(ConflictException);
  });

  it('handles rerun confirmation, restoreStatus, discover and selectPages validation', async () => {
    const { service, repo, discovery } = buildDeps();
    repo.run.mockResolvedValue(makeRunRow({ status: 'done' }));
    repo.lostEditableData.mockResolvedValueOnce(2);

    await expect(service.rerun(1, { confirm: false })).rejects.toThrow(
      ConflictException,
    );

    repo.lostEditableData.mockResolvedValueOnce(2);
    await service.rerun(1, { confirm: true });
    expect(repo.prepareRerun).toHaveBeenCalledWith(1);

    repo.setStatus.mockResolvedValueOnce(null);
    await expect(service.restoreStatus(99, 'failed')).rejects.toThrow(
      NotFoundException,
    );
    repo.setStatus.mockResolvedValueOnce(makeRunRow({ status: 'failed' }));
    expect((await service.restoreStatus(1, 'failed')).status).toBe('failed');

    discovery.discover.mockResolvedValue({
      runId: 1,
      query: 'màng pe',
      cached: true,
      fetchedAt: NOW,
      results: [],
    });
    expect((await service.discover(1)).cached).toBe(true);

    repo.run.mockResolvedValueOnce(makeRunRow({ researchMode: 'domain' }));
    await expect(
      service.selectPages(1, { urls: ['https://a.vn/mang-pe'] }),
    ).rejects.toThrow(BadRequestException);

    repo.run.mockResolvedValueOnce(makeRunRow({ status: 'queued' }));
    await expect(
      service.selectPages(1, { urls: ['https://a.vn/mang-pe'] }),
    ).rejects.toThrow(ConflictException);

    repo.run.mockResolvedValueOnce(
      makeRunRow({ status: 'awaiting_selection' }),
    );
    repo.serpUrls.mockResolvedValueOnce(['https://a.vn/mang-pe']);
    await expect(
      service.selectPages(1, {
        urls: ['https://a.vn/mang-pe', 'https://a.vn/mang-pe'],
      }),
    ).rejects.toThrow('Danh sách URL bị trùng');
  });

  it('builds workspace, edits classification/candidates, filters listCandidates and builds approved handoff', async () => {
    const { service, repo } = buildDeps();
    const c1 = makeCandidateRow(1, {
      decision: editable('approved' as const, 'approved' as const),
      consensus: {
        state: 'consensus' as const,
        label: 'nen_viet' as const,
        score: 90,
        needsReview: false,
        reviewersOk: 3,
        reviewersTotal: 3,
        votes: { fit: 3, not_fit: 0, unsure: 0 },
        intent: 'commercial' as const,
        contentType: 'product_page' as const,
        factors: {
          productFit: 0.95,
          businessFit: 0.9,
          intentFit: 0.88,
          evidence: 0.85,
          agreement: 0.95,
        },
        explanation: ['Tốt'],
        computedAt: NOW,
      },
    });
    const c2 = makeCandidateRow(2, {
      decision: editable('pending' as const),
      consensus: null,
    });

    repo.run.mockResolvedValue(makeRunRow());
    repo.pages.mockResolvedValue([makePageRow(10)]);
    repo.sections.mockResolvedValue([]);
    repo.domainKeywords.mockResolvedValue([]);
    repo.classifications.mockResolvedValue([]);
    repo.latestReviewRound.mockResolvedValue(null);
    repo.candidates.mockResolvedValue([c2, c1]);
    repo.referenceOutline.mockResolvedValue(null);
    repo.reviewsForCandidates.mockResolvedValue(new Map());

    const ws = await service.workspace(1);
    expect(ws.candidateStats).toEqual({
      total: 2,
      approved: 1,
      rejected: 0,
      needsReview: 0,
      unreviewed: 1,
    });

    const filtered = await service.listCandidates(1, {
      label: 'unreviewed',
      limit: 10,
      offset: 0,
    });
    expect(filtered.total).toBe(1);
    expect(filtered.items[0]?.id).toBe(2);

    repo.classificationByPageId.mockResolvedValueOnce(null);
    await expect(
      service.editClassification(999, { kind: 'news_blog' }, 'tester'),
    ).rejects.toThrow(NotFoundException);

    repo.classificationByPageId.mockResolvedValueOnce({
      id: 1,
      runId: 1,
      pageId: 10,
      kind: editable('product' as const),
      intent: editable('commercial' as const),
      confidence: 0.9,
      method: 'rule',
      signals: [],
      ambiguous: false,
      updatedAt: NOW,
    });
    repo.updateClassification.mockResolvedValueOnce({
      id: 1,
      runId: 1,
      pageId: 10,
      kind: editable('product' as const, 'news_blog' as const),
      intent: editable('commercial' as const),
      confidence: 0.9,
      method: 'rule',
      signals: [],
      ambiguous: false,
      updatedAt: NOW,
    });
    const cls = await service.editClassification(
      10,
      { kind: 'news_blog' },
      'tester',
    );
    expect(cls.kind.edited).toBe('news_blog');

    repo.candidateById.mockResolvedValueOnce(null);
    await expect(
      service.editCandidate(999, { decision: 'approved' }, 'tester'),
    ).rejects.toThrow(NotFoundException);

    repo.candidateById.mockResolvedValueOnce(c1);
    repo.updateCandidate.mockResolvedValueOnce({
      ...c1,
      decision: editable('approved' as const, null),
    });
    const resetCand = await service.editCandidate(1, { reset: true }, 'tester');
    expect(resetCand.decision.edited).toBeNull();

    await expect(
      service.bulkDecision(1, { ids: [999], decision: 'approved' }, 'tester'),
    ).rejects.toThrow(BadRequestException);

    const bulk = await service.bulkDecision(
      1,
      { ids: [1, 2], decision: 'approved' },
      'tester',
    );
    expect(bulk).toEqual({ updated: 2 });

    const approvedHandoff = await service.approvedKeywordsHandoff(1);
    expect(approvedHandoff.keywords).toHaveLength(1);
    expect(approvedHandoff.keywords[0]?.candidateId).toBe(1);
  });
});

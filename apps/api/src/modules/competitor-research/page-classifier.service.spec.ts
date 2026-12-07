import type { AiCallService } from '../../core/llm/ai-call.service';
import type { CompetitorRepo } from './competitor.repo';
import { PageClassifierService } from './page-classifier.service';

function makeRun(id = 1) {
  return {
    id,
    clusterId: null,
    researchMode: 'keyword' as const,
    clusterName: 'màng pe',
    intent: null,
    focusKeyword: 'màng pe',
    secondaryKeywords: [],
    status: 'analyzing' as const,
    selectedUrls: [],
    notes: [],
    error: null,
    startedBy: 'tester',
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
}

function makePage(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    runId: 1,
    url: 'https://shop.vn/san-pham/mang-pe-quan-tay',
    domain: 'shop.vn',
    position: 1,
    title: 'Màng PE quấn tay giá sỉ',
    metaDescription: 'Mua màng PE quấn tay giao nhanh',
    snippet: 'Bán màng PE quấn tay giá rẻ',
    h1: 'Màng PE quấn tay',
    wordCount: 450,
    contentExcerpt: 'Đặt mua màng PE quấn tay ngay hôm nay',
    schemaTypes: ['Product'],
    crawlError: null,
    crawledAt: '2026-12-07T00:00:00.000Z',
    ...overrides,
  };
}

describe('PageClassifierService', () => {
  const buildRepo = () => ({
    run: jest.fn(),
    pages: jest.fn(),
    sections: jest.fn(),
    classifications: jest.fn(),
    upsertClassification: jest.fn(),
    addNote: jest.fn(),
  });

  const buildAi = () => ({
    call: jest.fn(),
  });

  const makeService = (
    repo: ReturnType<typeof buildRepo>,
    ai: ReturnType<typeof buildAi>,
  ) =>
    new PageClassifierService(
      repo as unknown as CompetitorRepo,
      ai as unknown as AiCallService,
    );

  it('throws when run does not exist', async () => {
    const repo = buildRepo();
    repo.run.mockResolvedValue(null);
    const service = makeService(repo, buildAi());

    await expect(service.classifyRun(999)).rejects.toThrow(
      'Không có lượt đối thủ 999',
    );
  });

  it('returns 0 when run has no pages', async () => {
    const repo = buildRepo();
    repo.run.mockResolvedValue(makeRun());
    repo.pages.mockResolvedValue([]);
    const service = makeService(repo, buildAi());

    await expect(service.classifyRun(1)).resolves.toBe(0);
    expect(repo.upsertClassification).not.toHaveBeenCalled();
  });

  it('classifies clear pages by rules without calling AI and preserves user edits', async () => {
    const repo = buildRepo();
    const ai = buildAi();
    repo.run.mockResolvedValue(makeRun());
    repo.pages.mockResolvedValue([makePage({ id: 10 })]);
    repo.sections.mockResolvedValue([
      { id: 1, pageId: 10, level: 2, text: 'Thông số kỹ thuật', position: 0 },
    ]);
    repo.classifications.mockResolvedValue([
      {
        id: 5,
        runId: 1,
        pageId: 10,
        kind: {
          ai: 'unknown',
          aiReason: 'old',
          edited: 'category',
          editedBy: 'reviewer',
          editedAt: '2026-12-07T01:00:00.000Z',
        },
        intent: {
          ai: null,
          aiReason: null,
          edited: 'transactional',
          editedBy: 'reviewer',
          editedAt: '2026-12-07T01:00:00.000Z',
        },
        confidence: 0.5,
        method: 'rule',
        signals: [],
        ambiguous: true,
        updatedAt: '2026-12-07T01:00:00.000Z',
      },
    ]);

    const service = makeService(repo, ai);
    const count = await service.classifyRun(1, true);

    expect(count).toBe(1);
    expect(ai.call).not.toHaveBeenCalled();
    expect(repo.upsertClassification).toHaveBeenCalledWith(
      expect.objectContaining({
        runId: 1,
        pageId: 10,
        kind: expect.objectContaining({
          edited: 'category',
          editedBy: 'reviewer',
        }),
        intent: expect.objectContaining({
          edited: 'transactional',
          editedBy: 'reviewer',
        }),
      }),
    );
  });

  it('uses AI to disambiguate ambiguous pages and ignores invalid pageIds', async () => {
    const repo = buildRepo();
    const ai = buildAi();
    repo.run.mockResolvedValue(makeRun());
    repo.pages.mockResolvedValue([
      makePage({
        id: 20,
        url: 'https://example.vn/mang-pe',
        domain: 'example.vn',
        title: 'Màng PE',
        metaDescription: null,
        snippet: 'Màng PE bọc hàng',
        h1: 'Màng PE',
        contentExcerpt: 'Thông tin chung về màng PE.',
        schemaTypes: [],
        wordCount: 180,
      }),
    ]);
    repo.sections.mockResolvedValue([]);
    repo.classifications.mockResolvedValue([]);
    ai.call.mockResolvedValue({
      items: [
        {
          pageId: 20,
          kind: 'news_blog',
          intent: 'informational',
          confidence: 0.88,
          reason: 'Nội dung giải thích tổng quan về màng PE',
        },
        {
          pageId: 9999,
          kind: 'product',
          intent: 'transactional',
          confidence: 0.9,
          reason: 'Trang không tồn tại trong input',
        },
      ],
    });

    const service = makeService(repo, ai);
    const count = await service.classifyRun(1, true);

    expect(count).toBe(1);
    expect(ai.call).toHaveBeenCalledTimes(1);
    expect(repo.upsertClassification).toHaveBeenCalledWith(
      expect.objectContaining({
        pageId: 20,
        method: 'ai',
        confidence: 0.88,
        ambiguous: false,
        kind: expect.objectContaining({ ai: 'news_blog' }),
        intent: expect.objectContaining({ ai: 'informational' }),
      }),
    );
  });

  it('falls back to rule result and logs a note when AI call fails', async () => {
    const repo = buildRepo();
    const ai = buildAi();
    repo.run.mockResolvedValue(makeRun());
    repo.pages.mockResolvedValue([
      makePage({
        id: 30,
        url: 'https://example.vn/trang-mo-ho',
        domain: 'example.vn',
        title: 'Màng PE',
        metaDescription: null,
        snippet: null,
        h1: null,
        contentExcerpt: null,
        schemaTypes: [],
        wordCount: 50,
      }),
    ]);
    repo.sections.mockResolvedValue([]);
    repo.classifications.mockResolvedValue([]);
    ai.call.mockRejectedValue(new Error('Provider timeout'));

    const service = makeService(repo, ai);
    const count = await service.classifyRun(1, true);

    expect(count).toBe(1);
    expect(repo.addNote).toHaveBeenCalledWith(
      1,
      expect.stringContaining('Provider timeout'),
    );
    expect(repo.upsertClassification).toHaveBeenCalledWith(
      expect.objectContaining({ pageId: 30, method: 'rule' }),
    );
  });
});

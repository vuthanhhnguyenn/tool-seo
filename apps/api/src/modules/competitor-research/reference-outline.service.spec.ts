import { AiCallService } from '../../core/llm/ai-call.service';
import { testMongo } from '../../core/db/testing';
import { fakeCatalog } from '../keyword-research/testing';
import { CandidateService } from './candidate.service';
import { CompetitorRepo } from './competitor.repo';
import { ReferenceOutlineService } from './reference-outline.service';

describe('ReferenceOutlineService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  it('generates multi-page options with 3 titles and strips hallucinated candidateIds and URLs', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'keyword',
      clusterName: 'hộp carton',
      intent: null,
      focusKeyword: 'hộp carton đóng hàng',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: ['https://rival.vn/hop-carton'],
      startedBy: 'dev@hupuna.com',
    });
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://rival.vn/hop-carton',
        domain: 'rival.vn',
        title: 'Hộp carton đóng hàng giá sỉ',
        snippet: 'Hộp carton 3 lớp, 5 lớp',
        position: 1,
      },
    ]);
    await new CandidateService(repo).extractForRun(run.id);
    const candidates = await repo.candidates(run.id);
    const validId = candidates[0].id;

    const ai = {
      call: jest.fn().mockResolvedValue({
        options: [
          {
            id: 'opt-1',
            contentType: 'category_page',
            angle: 'Trang danh mục bán sỉ lẻ',
            targetAudience: 'Shop online & kho hàng',
            summary: 'Tổng hợp quy cách hộp carton Hupuna.',
            titleOptions: [
              'Hộp carton đóng hàng giá xưởng đủ kích thước cho shop',
              'Hộp carton đóng hàng ship COD bền nhẹ quy cách rõ ràng',
              'Hộp carton đóng hàng 3 lớp, 5 lớp cho kho và shop lẻ',
            ],
            metaDescription:
              'Tổng hợp hộp carton đóng hàng 3 lớp, 5 lớp đủ kích thước cho shop online và kho vận. Xem quy cách sóng giấy, cách chọn hộp phù hợp tại Hupuna.',
            slug: 'hop-carton-dong-hang-du-kich-thuoc',
            suggestedH1: 'Hộp carton đóng hàng đủ kích thước',
            sections: [
              {
                id: 'opt-1-sec-1',
                tag: 'h2',
                heading: 'Phân loại hộp carton 3 lớp và 5 lớp',
                group: 'mandatory',
                reason: 'Nhiều đối thủ top SERP đều phân tích loại sóng.',
                candidateIds: [validId, 999999],
                evidenceUrls: [
                  'https://rival.vn/hop-carton',
                  'https://hallucinated.example/fake',
                ],
              },
            ],
          },
          {
            id: 'opt-2',
            contentType: 'blog',
            angle: 'Bài blog hướng dẫn chọn hộp',
            targetAudience: 'Chủ shop mới bắt đầu đóng gói',
            summary: 'Hướng dẫn chọn kích thước và sóng giấy phù hợp.',
            titleOptions: [
              'Hộp carton đóng hàng: cách chọn kích thước chuẩn nhất',
              'Hộp carton đóng hàng không bị móp méo khi vận chuyển',
              'Hộp carton đóng hàng 3 lớp hay 5 lớp phù hợp với bạn',
            ],
            metaDescription:
              'Hướng dẫn chọn hộp carton đóng hàng đúng kích thước và độ dày sóng giấy giúp bảo vệ sản phẩm tốt, tối ưu chi phí đóng gói cho shop online.',
            slug: 'cach-chon-hop-carton-dong-hang',
            suggestedH1: 'Hướng dẫn chọn hộp carton đóng hàng chuẩn',
            sections: [
              {
                id: 'opt-2-sec-1',
                tag: 'h2',
                heading: 'Cách đo kích thước sản phẩm chọn hộp',
                group: 'opportunity',
                reason: 'Giúp khách tránh mua nhầm size.',
                candidateIds: [validId],
                evidenceUrls: ['https://rival.vn/hop-carton'],
              },
            ],
          },
        ],
      }),
    } as unknown as AiCallService;

    const svc = new ReferenceOutlineService(
      repo,
      ai,
      fakeCatalog() as never,
      db,
    );
    const saved = await svc.generate(run.id);

    expect(saved.outline.options).toHaveLength(2);
    expect(saved.outline.options![0].titleOptions).toHaveLength(3);
    expect(saved.outline.sections[0].candidateIds).toEqual([validId]);
    expect(saved.outline.sections[0].evidenceUrls).toEqual([
      'https://rival.vn/hop-carton',
    ]);
    expect((await repo.referenceOutline(run.id))?.id).toBe(saved.id);
  });

  it('supports manual updateOption and localized aiEditItem with rule re-validation', async () => {
    const db = mongo.db;
    const repo = new CompetitorRepo(db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      researchMode: 'keyword',
      clusterName: 'màng PE',
      intent: null,
      focusKeyword: 'màng PE quấn hàng',
      secondaryKeywords: [],
      status: 'done',
      selectedUrls: ['https://rival.vn/mang-pe'],
      startedBy: 'dev@hupuna.com',
    });
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://rival.vn/mang-pe',
        domain: 'rival.vn',
        title: 'Màng PE quấn hàng giá sỉ',
        snippet: 'Màng PE bọc pallet',
        position: 1,
      },
    ]);
    await new CandidateService(repo).extractForRun(run.id);
    const validId = (await repo.candidates(run.id))[0].id;

    await repo.saveReferenceOutline({
      runId: run.id,
      roundId: null,
      model: 'gemini-2.5-flash',
      promptVersion: 'v1',
      outline: {
        recommendedContentType: 'product_page',
        summary: 'Tóm tắt ban đầu.',
        suggestedH1: 'Màng PE quấn hàng',
        sections: [
          {
            id: 'opt-1-sec-1',
            tag: 'h2',
            heading: 'Thông số kỹ thuật màng PE',
            group: 'mandatory',
            reason: 'Cung cấp thông số chính.',
            candidateIds: [validId],
            evidenceUrls: ['https://rival.vn/mang-pe'],
          },
        ],
        options: [
          {
            id: 'opt-1',
            contentType: 'product_page',
            angle: 'Trang sản phẩm',
            targetAudience: 'Khách B2B',
            summary: 'Tóm tắt ban đầu.',
            titleOptions: ['Màng PE quấn hàng khổ chuẩn độ bền cao giao nhanh'],
            metaDescription:
              'Màng PE quấn hàng chất lượng cao chịu lực tốt giúp cố định pallet và bảo vệ hàng hóa an toàn trong quá trình vận chuyển.',
            slug: 'mang-pe-quan-hang',
            suggestedH1: 'Màng PE quấn hàng',
            sections: [
              {
                id: 'opt-1-sec-1',
                tag: 'h2',
                heading: 'Thông số kỹ thuật màng PE',
                group: 'mandatory',
                reason: 'Cung cấp thông số chính.',
                candidateIds: [validId],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
            ],
          },
        ],
      },
    });

    const aiCall = jest.fn().mockResolvedValue({
      titleOptions: null,
      metaDescription: null,
      slug: null,
      suggestedH1: null,
      summary: null,
      replacementSections: [
        {
          id: 'opt-1-sec-1',
          tag: 'h2',
          heading: 'Quy cách và thông số màng PE quấn hàng',
          group: 'mandatory',
          reason: 'Tổng quan quy cách chuẩn.',
          candidateIds: [validId, 99999],
          evidenceUrls: ['https://rival.vn/mang-pe', 'https://fake.invalid/x'],
        },
        {
          id: 'sub-1',
          tag: 'h3',
          heading: 'Độ dày màng PE phổ biến (17–23 micron)',
          group: 'opportunity',
          reason: 'Giúp chọn đúng độ dày.',
          candidateIds: [],
          evidenceUrls: [],
        },
        {
          id: 'sub-2',
          tag: 'h3',
          heading: 'Khổ rộng và trọng lượng cuộn tiêu chuẩn',
          group: 'opportunity',
          reason: 'Giúp chọn đúng khổ cuộn.',
          candidateIds: [],
          evidenceUrls: [],
        },
      ],
      note: 'Đã tách thành 1 H2 và 2 H3 theo yêu cầu.',
    });

    const svc = new ReferenceOutlineService(
      repo,
      { call: aiCall } as unknown as AiCallService,
      fakeCatalog() as never,
      db,
    );

    // 1. Manual update
    const manuallyUpdated = await svc.updateOption(run.id, {
      optionId: 'opt-1',
      suggestedH1: 'Màng PE quấn hàng chuyên dụng Hupuna',
      slug: 'Mang-PE-Quan-Hang-Hupuna',
    });
    expect(manuallyUpdated.outline.suggestedH1).toBe(
      'Màng PE quấn hàng chuyên dụng Hupuna',
    );
    expect(manuallyUpdated.outline.options?.[0].slug).toBe(
      'mang-pe-quan-hang-hupuna',
    );
    expect(manuallyUpdated.outline.ruleReport).toBeDefined();

    // 2. Localized AI edit on a single section
    const preview = await svc.aiEditItem(run.id, {
      optionId: 'opt-1',
      target: 'section',
      sectionId: 'opt-1-sec-1',
      instruction: 'Tách mục này thành 1 H2 và 2 H3 về độ dày và khổ cuộn',
    });
    expect(preview.proposedOption.sections).toHaveLength(3);
    expect(preview.proposedOption.sections[0].candidateIds).toEqual([validId]);
    expect(preview.proposedOption.sections[0].evidenceUrls).toEqual([
      'https://rival.vn/mang-pe',
    ]);
    expect(preview.note).toContain('1 H2 và 2 H3');
  });
});

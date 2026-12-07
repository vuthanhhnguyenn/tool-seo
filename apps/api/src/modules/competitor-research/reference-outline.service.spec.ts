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
});

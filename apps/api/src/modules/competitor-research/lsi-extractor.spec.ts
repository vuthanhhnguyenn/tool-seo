import { isLongTailKeyword } from '@seo/shared';
import type { AiCallService } from '../../core/llm/ai-call.service';
import { testMongo } from '../../core/db/testing';
import { fakeCatalog } from '../keyword-research/testing';
import { CompetitorRepo } from './competitor.repo';
import { extractLsiFromPages } from './lsi-extractor';
import { SemanticKeywordsService } from './semantic-keywords.service';

describe('LSI & Semantic Keywords', () => {
  it('classifies long-tail keywords accurately', () => {
    expect(isLongTailKeyword('màng PE')).toBe(false);
    expect(isLongTailKeyword('màng PE quấn tay')).toBe(true);
    expect(isLongTailKeyword('mua màng PE quấn pallet giá sỉ Hà Nội')).toBe(
      true,
    );
  });

  it('drops competitor brand names and generic words', () => {
    const mk = (host: string) => ({
      url: `https://${host}/mang-pe`,
      title: 'Bao Bì Phú Thành - màng PE quấn pallet chống bụi',
      h1: 'Khả năng sử dụng màng PE quấn pallet',
      metaDescription: 'Cam kết chất lượng, màng PE quấn pallet chống bụi.',
      contentExcerpt:
        'Quá trình sử dụng màng PE quấn pallet chống bụi hiệu quả.',
      headings: ['Quấn pallet chống bụi'],
    });
    const lsi = extractLsiFromPages('màng PE', [
      mk('baobiphuthanh.com'),
      mk('baobiphuthanh.vn'),
    ]);
    const keys = lsi.map((i) => i.normalizedKey);
    expect(keys).not.toContain('phu thanh');
    expect(keys).not.toContain('su dung');
    expect(keys).not.toContain('kha nang');
    expect(keys).toContain('quan pallet');
  });

  it('extracts multi-page LSI phrases and filters boilerplate and seed keyword', () => {
    const pages = [
      {
        url: 'https://a.vn/mang-pe',
        title: 'Màng PE quấn pallet độ dày micron chuẩn',
        h1: 'Màng PE nhựa LDPE nguyên sinh',
        metaDescription:
          'Chống bụi ẩm, co giãn tốt cho kho vận. Xem thêm ngay.',
        contentExcerpt:
          'Màng chít lõi giấy dùng quấn pallet và bảo vệ hàng hóa. Liên hệ hotline.',
        headings: ['Thông số độ dày micron', 'Ứng dụng quấn pallet kho xưởng'],
      },
      {
        url: 'https://b.vn/mang-pe',
        title: 'Màng chít bọc hàng nhựa LDPE nguyên sinh',
        h1: 'Màng PE lõi giấy độ dày micron cao',
        metaDescription: 'Quấn pallet chắc chắn, chống bụi ẩm hiệu quả.',
        contentExcerpt:
          'Màng chít quấn pallet làm từ nhựa LDPE nguyên sinh có độ dày micron đa dạng.',
        headings: ['Ưu điểm chống bụi ẩm', 'Quy cách lõi giấy'],
      },
      {
        url: 'https://c.vn/mang-pe',
        title: 'Báo giá màng chít quấn pallet',
        h1: 'Màng PE chống bụi ẩm cho kho hàng',
        metaDescription: 'Lõi giấy chắc chắn, nhựa LDPE dẻo dai.',
        contentExcerpt:
          'Sản phẩm nhựa LDPE nguyên sinh giúp quấn pallet an toàn.',
        headings: ['Phân loại độ dày micron'],
      },
      {
        url: 'https://d.vn/mang-pe',
        title: 'Màng PE công nghiệp',
        h1: 'Màng chít quấn pallet',
        metaDescription: 'Liên hệ ngay trang chủ xem thêm.',
        contentExcerpt: 'Màng chít lõi giấy chống bụi ẩm.',
        headings: [],
      },
    ];

    const lsi = extractLsiFromPages('màng PE', pages);
    const keys = lsi.map((i) => i.normalizedKey);

    expect(lsi.length).toBeGreaterThan(0);
    expect(keys).not.toContain('mang pe');
    expect(
      keys.some((k) => k.includes('xem them') || k.includes('lien he')),
    ).toBe(false);
    expect(keys.some((k) => k.includes('quan pallet'))).toBe(true);
    expect(keys.some((k) => k.includes('loi giay'))).toBe(true);
    expect(lsi.every((i) => i.kind === 'lsi' && i.pageCount >= 2)).toBe(true);
  });

  it('extracts LSI, enriches Semantic via AI, and updates selections/manual terms', async () => {
    const mongo = await testMongo();
    try {
      const repo = new CompetitorRepo(mongo.db, mongo.client);
      const run = await repo.createRun({
        clusterId: null,
        researchMode: 'keyword',
        clusterName: 'màng PE',
        intent: null,
        focusKeyword: 'màng PE',
        secondaryKeywords: [],
        status: 'done',
        selectedUrls: ['https://a.vn/mang-pe'],
        startedBy: 'tester',
      });
      await repo.replaceSerpPages(run.id, [
        {
          url: 'https://a.vn/mang-pe',
          domain: 'a.vn',
          title: 'Màng chít quấn pallet lõi giấy',
          snippet: 'Nhựa LDPE nguyên sinh chống bụi ẩm',
          position: 1,
        },
      ]);

      const ai = {
        call: jest.fn().mockResolvedValue({
          items: [
            {
              term: 'nhựa LDPE nguyên sinh',
              category: 'spec_material',
              reason: 'Giải thích chất liệu tạo độ dẻo dai của màng PE.',
            },
            {
              term: 'đóng gói kho vận B2B',
              category: 'application',
              reason: 'Nhấn mạnh bối cảnh sử dụng thực tế cho doanh nghiệp.',
            },
          ],
        }),
      } as unknown as AiCallService;

      const service = new SemanticKeywordsService(
        repo,
        ai,
        fakeCatalog() as never,
      );

      const generated = await service.generateSemantic(run.id);
      expect(
        generated.items.some(
          (i) => i.kind === 'semantic' && i.term === 'nhựa LDPE nguyên sinh',
        ),
      ).toBe(true);

      const added = await service.update(run.id, {
        addManual: [
          {
            term: 'màng bọc pallet xuất khẩu',
            kind: 'semantic',
            category: 'application',
          },
        ],
      });
      const manual = added.items.find(
        (i) => i.term === 'màng bọc pallet xuất khẩu',
      );
      expect(manual?.source).toBe('manual');

      const toggled = await service.update(run.id, {
        selectedIds: manual ? [manual.id] : [],
      });
      expect(toggled.items.filter((i) => i.selected)).toHaveLength(1);
    } finally {
      await mongo.close();
    }
  });
});

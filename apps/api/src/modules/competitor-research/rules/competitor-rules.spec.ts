import { loadRuleConfig } from '../../../core/rules/config/rule-config';
import { runRules } from '../../../core/rules/engine/runner';
import { classifyRules } from './classify.rules';
import { referenceOutlineRules } from './outline.rules';
import { competitorPreflightRules } from './preflight.rules';
import { reviewRules } from './review.rules';
import { resolveRunTopicKeyword } from '../run-topic';

const cfg = loadRuleConfig();

describe('competitor-research rules', () => {
  it('preflight rules warn on empty catalog / <3 crawled pages and block missing prompt', async () => {
    const res = await runRules(
      competitorPreflightRules,
      {
        productCount: 0,
        crawledPageCount: 2,
        promptFiles: ['competitor-research/non-existent.md'],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    expect(res.findings.map((f) => f.ruleId)).toEqual([
      'PF-01',
      'PF-06',
      'CO-06',
    ]);
  });

  it('classify rules reject invalid kind/intent, generic reasons, bad confidence and unknown pageId', async () => {
    const res = await runRules(
      classifyRules,
      {
        inputPageIds: [1, 2],
        items: [
          {
            pageId: 1,
            kind: 'irrelevant',
            intent: 'commercial',
            confidence: 1.5,
            reason: 'vì phù hợp',
          },
          {
            pageId: 99,
            kind: 'blog',
            intent: 'informational',
            confidence: 0.8,
            reason: 'Bài viết hướng dẫn chi tiết cách dùng màng PE.',
          },
        ],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    const ids = new Set(res.findings.map((f) => f.ruleId));
    expect(ids.has('TY-02')).toBe(true);
    expect(ids.has('G-04')).toBe(true);
    expect(ids.has('G-05')).toBe(true);
    expect(ids.has('G-14')).toBe(true);
  });

  it('review rules catch fabricated SEO metrics (G-01), generic reasons (G-04) and fake evidenceIds (G-14)', async () => {
    const res = await runRules(
      reviewRules,
      {
        candidates: [{ id: 10, hasMetrics: false, evidenceIds: ['ev-1'] }],
        items: [
          {
            candidateId: 10,
            verdict: 'fit',
            reason: 'Từ này có search volume 5000 nên rất tốt.',
            evidenceIds: ['ev-1', 'ev-fake'],
          },
        ],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    const ids = new Set(res.findings.map((f) => f.ruleId));
    expect(ids.has('G-01')).toBe(true);
    expect(ids.has('G-14')).toBe(true);
  });

  it('review rule CO-07 blocks approving location-tagged keywords when seed has no location', async () => {
    const blocked = await runRules(
      reviewRules,
      {
        seedKeyword: 'in hộp giấy cứng cao cấp',
        candidates: [
          {
            id: 21,
            keyword: 'In bao bì hộp giấy, túi giấy Bình Chánh',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
          {
            id: 22,
            keyword: 'Giá in hộp giấy cứng cao cấp',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
        ],
        items: [
          {
            candidateId: 21,
            verdict: 'fit',
            reason: 'Khớp sản phẩm hộp giấy trong catalog Hupuna (ev-1).',
            evidenceIds: ['ev-1'],
          },
          {
            candidateId: 22,
            verdict: 'fit',
            reason: 'Khớp trực tiếp nhu cầu báo giá hộp giấy (ev-1).',
            evidenceIds: ['ev-1'],
          },
        ],
      },
      cfg,
    );
    expect(blocked.passed).toBe(false);
    expect(blocked.findings.map((f) => [f.ruleId, f.quote])).toEqual([
      ['CO-07', '21'],
    ]);

    const allowedWhenRejected = await runRules(
      reviewRules,
      {
        seedKeyword: 'in hộp giấy cứng cao cấp',
        candidates: [
          {
            id: 21,
            keyword: 'Báo giá in hộp giấy cứng cao cấp tại TPHCM',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
        ],
        items: [
          {
            candidateId: 21,
            verdict: 'reject',
            reason: 'Từ khóa gắn địa điểm cục bộ TPHCM không thuộc từ khóa gốc (ev-1).',
            evidenceIds: ['ev-1'],
          },
        ],
      },
      cfg,
    );
    expect(allowedWhenRejected.passed).toBe(true);
  });

  it('outline rules reuse core writer rules (OL-01/03/04/12/13/15/17/19) + competitor rules (CO-06/OL-02/11)', async () => {
    const res = await runRules(
      referenceOutlineRules,
      {
        seedKeyword: 'màng PE',
        crawledPageCount: 2,
        allowedCandidateIds: new Set([1]),
        allowedUrls: new Set(['https://rival.vn/mang-pe']),
        options: [
          {
            id: 'opt-1',
            contentType: 'blog',
            angle: 'Hướng dẫn',
            targetAudience: 'Shop online',
            summary: 'Hướng dẫn chọn màng PE.',
            titleOptions: [
              'QUÁ NGẮN 🔥',
              'Màng PE tốt nhất thị trường hiện nay cho bạn',
            ],
            metaDescription: 'Quá ngắn, click ngay',
            slug: 'Sai_Slug_Khong_Chua_Tu_Khoa',
            suggestedH1: 'Màng PE là gì',
            sections: [
              {
                id: 's1',
                tag: 'h2',
                heading: 'Tổng quan về màng PE →',
                group: 'mandatory',
                reason: 'Giới thiệu chung.',
                candidateIds: [1],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
              {
                id: 's2',
                tag: 'h2',
                heading: 'Cách Chọn Màng PE Quấn Tay Chuẩn Nhất',
                group: 'opportunity',
                reason: 'Giúp chọn đúng loại.',
                candidateIds: [1],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
              {
                id: 's3',
                tag: 'h2',
                heading: 'Kết luận',
                group: 'faq',
                reason: 'Tóm lại.',
                candidateIds: [],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
            ],
          },
        ],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    const ids = new Set(res.findings.map((f) => f.ruleId));
    expect(ids.has('CO-06')).toBe(true);
    expect(ids.has('OL-01')).toBe(true);
    expect(ids.has('OL-02')).toBe(true);
    expect(ids.has('OL-03')).toBe(true);
    expect(ids.has('OL-04')).toBe(false);
    expect(ids.has('OL-11')).toBe(true);
    expect(ids.has('OL-12')).toBe(true);
    expect(ids.has('OL-13')).toBe(true);
    expect(ids.has('OL-15')).toBe(true);
    expect(ids.has('OL-17')).toBe(true);
    expect(ids.has('OL-19')).toBe(true);
  });

  it('passes a clean reference outline that obeys all writer + competitor rules', async () => {
    const res = await runRules(
      referenceOutlineRules,
      {
        seedKeyword: 'màng PE',
        crawledPageCount: 5,
        allowedCandidateIds: new Set([1, 2, 3, 4]),
        allowedUrls: new Set(['https://rival.vn/mang-pe']),
        options: [
          {
            id: 'opt-1',
            contentType: 'blog',
            angle: 'Bài blog hướng dẫn',
            targetAudience: 'Shop online & kho nhỏ',
            summary:
              'Hướng dẫn chọn đúng khổ và độ dày màng PE theo nhu cầu đóng gói.',
            titleOptions: [
              'Màng PE là gì? Phân loại và cách chọn khổ cuộn phù hợp',
              'Màng PE quấn hàng: công dụng, độ dày và lưu ý khi mua',
              'Màng PE quấn tay và quấn máy khác nhau ở những điểm nào',
            ],
            metaDescription:
              'Tìm hiểu màng PE là gì, các loại cuộn quấn tay và quấn máy phổ biến, cách chọn khổ và độ dày phù hợp nhu cầu đóng gói của shop và kho hàng.',
            slug: 'mang-pe-la-gi-cach-chon-mua',
            suggestedH1: 'Màng PE là gì? Phân loại và cách chọn mua',
            sections: [
              {
                id: 's1',
                tag: 'h2',
                heading: 'Màng PE quấn hàng là gì và dùng trong trường hợp nào',
                group: 'mandatory',
                reason:
                  'Giải thích rõ bản chất vật liệu theo nhu cầu tìm hiểu.',
                candidateIds: [1],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
              {
                id: 's2',
                tag: 'h2',
                heading: 'Phân biệt màng PE quấn tay và quấn máy',
                group: 'opportunity',
                reason: 'Tận dụng thông số quy cách thật trong catalog Hupuna.',
                candidateIds: [2],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
              {
                id: 's3',
                tag: 'h2',
                heading: 'Cách chọn khổ cuộn và độ dày theo loại hàng đóng gói',
                group: 'mandatory',
                reason:
                  'Giúp khách tránh mua sai độ dày gây rách khi vận chuyển.',
                candidateIds: [3],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
              {
                id: 's4',
                tag: 'h2',
                heading:
                  'Tiêu chí kiểm tra chất lượng cuộn hàng trước khi đặt mua',
                group: 'opportunity',
                reason: 'Checklist thực tế thay cho mục kết luận chung chung.',
                candidateIds: [4],
                evidenceUrls: ['https://rival.vn/mang-pe'],
              },
            ],
          },
        ],
      },
      cfg,
    );
    expect(res.findings).toEqual([]);
    expect(res.passed).toBe(true);
  });

  it('resolves topic keyword (never competitor domain) in domain mode and blocks competitor names in outlines', async () => {
    expect(
      resolveRunTopicKeyword({
        researchMode: 'domain',
        focusKeyword: 'dizota.vn',
        secondaryKeywords: ['hộp carton'],
      }),
    ).toBe('hộp carton');
    expect(
      resolveRunTopicKeyword(
        {
          researchMode: 'domain',
          focusKeyword: 'dizota.vn',
          secondaryKeywords: [],
        },
        ['thùng carton 3 lớp'],
      ),
    ).toBe('thùng carton 3 lớp');

    const res = await runRules(
      referenceOutlineRules,
      {
        seedKeyword: 'hộp carton',
        crawledPageCount: 5,
        allowedCandidateIds: new Set([1]),
        allowedUrls: new Set(['https://dizota.vn/hop-carton']),
        competitorDomains: ['dizota.vn'],
        options: [
          {
            id: 'opt-1',
            contentType: 'category_page',
            angle: 'Trang danh mục',
            targetAudience: 'Chủ shop',
            summary: 'Danh mục hộp carton theo quy cách.',
            titleOptions: [
              'Dizota.vn hộp carton nắp đối, nắp gài và tiêu chí chọn',
              'Hộp carton nắp đối giá sỉ cho shop bán hàng toàn quốc',
              'Hộp carton 3 lớp và 5 lớp đóng hàng theo kích thước',
            ],
            metaDescription:
              'Hộp carton các kích thước phổ biến, phân loại 3 lớp 5 lớp nắp đối và tiêu chí chọn mua đúng nhu cầu đóng gói hàng hóa cho chủ shop và doanh nghiệp.',
            slug: 'dizota-vn-hop-carton-theo-nhom-san-pham',
            suggestedH1: 'Hộp carton đóng hàng theo kích thước',
            sections: [
              {
                id: 's1',
                tag: 'h2',
                heading: 'Phân loại hộp carton theo kiểu dáng nắp',
                group: 'mandatory',
                reason: 'Giúp chọn đúng loại hộp.',
                candidateIds: [1],
                evidenceUrls: ['https://dizota.vn/hop-carton'],
              },
              {
                id: 's2',
                tag: 'h2',
                heading: 'Tiêu chí chọn độ dày sóng 3 lớp và 5 lớp',
                group: 'mandatory',
                reason: 'Tránh bẹp móp khi vận chuyển.',
                candidateIds: [],
                evidenceUrls: ['https://dizota.vn/hop-carton'],
              },
              {
                id: 's3',
                tag: 'h2',
                heading: 'Kích thước đóng hàng phổ biến theo ngành',
                group: 'opportunity',
                reason: 'Tận dụng catalog Hupuna.',
                candidateIds: [],
                evidenceUrls: ['https://dizota.vn/hop-carton'],
              },
              {
                id: 's4',
                tag: 'h2',
                heading: 'Quy trình đặt sản xuất và kiểm hàng thực tế',
                group: 'opportunity',
                reason: 'Minh bạch bước đặt mua.',
                candidateIds: [],
                evidenceUrls: ['https://dizota.vn/hop-carton'],
              },
            ],
          },
        ],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    expect(res.findings.some((f) => f.ruleId === 'G-09' && f.level === 'H')).toBe(
      true,
    );
    expect(
      res.findings.some((f) => f.message.includes('dizota.vn')),
    ).toBe(true);
    expect(
      res.findings.some((f) => f.message.includes('dizota')),
    ).toBe(true);
  });

  it('review rules G-09 and CO-08 block approving competitor-brand/SKU and conflicting-subtype keywords', async () => {
    const res = await runRules(
      reviewRules,
      {
        seedKeyword: 'Hộp xé mở nhanh',
        competitorDomains: ['dizota.vn', 'vuabaobigiay.vn'],
        candidates: [
          {
            id: 31,
            keyword: 'Hộp carton Dizota giá sỉ',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
          {
            id: 32,
            keyword: 'Hộp giấy cứng nắp mở HS123 RECOLOR',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
          {
            id: 33,
            keyword: 'Hộp carton nắp rời',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
          {
            id: 34,
            keyword: 'Hộp carton dây kéo xé mở',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
          {
            id: 35,
            keyword: 'So sánh hộp xé mở nhanh và hộp nắp rời',
            hasMetrics: false,
            evidenceIds: ['ev-1'],
          },
        ],
        items: [
          {
            candidateId: 31,
            verdict: 'fit',
            reason: 'Từ khóa chứa tên thương hiệu đối thủ nhưng vẫn thử duyệt (ev-1).',
            evidenceIds: ['ev-1'],
          },
          {
            candidateId: 32,
            verdict: 'fit',
            reason: 'Từ khóa sản phẩm có mã SKU và hãng khác (ev-1).',
            evidenceIds: ['ev-1'],
          },
          {
            candidateId: 33,
            verdict: 'fit',
            reason: 'Từ khóa hộp nắp rời khác dòng sản phẩm (ev-1).',
            evidenceIds: ['ev-1'],
          },
          {
            candidateId: 34,
            verdict: 'fit',
            reason: 'Khớp trực tiếp dòng hộp carton dây kéo xé mở (ev-1).',
            evidenceIds: ['ev-1'],
          },
          {
            candidateId: 35,
            verdict: 'fit',
            reason: 'Bài so sánh đúng chủ đề hộp xé mở nhanh với hộp nắp rời (ev-1).',
            evidenceIds: ['ev-1'],
          },
        ],
      },
      cfg,
    );
    expect(res.passed).toBe(false);
    const byId = res.findings.map((f) => [f.ruleId, f.quote]);
    expect(byId).toContainEqual(['G-09', '31']);
    expect(byId).toContainEqual(['G-09', '32']);
    expect(byId).toContainEqual(['CO-08', '33']);
    expect(res.findings.some((f) => f.quote === '34')).toBe(false);
    expect(res.findings.some((f) => f.quote === '35')).toBe(false);
  });
});

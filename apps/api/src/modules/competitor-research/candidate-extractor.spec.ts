import {
  extractKeywordCandidates,
  normalizeCandidateKey,
} from './candidate-extractor';

describe('candidate-extractor', () => {
  it('normalizes accented, unaccented and numbered phrases to the same key', () => {
    expect(normalizeCandidateKey('1. Hộp carton đóng hàng!')).toBe(
      'hop carton dong hang',
    );
    expect(normalizeCandidateKey('hop carton dong hang')).toBe(
      'hop carton dong hang',
    );
  });

  it('extracts sourced candidates, merges near-duplicates, skips irrelevant pages and never fabricates metrics', () => {
    const result = extractKeywordCandidates({
      seedKeyword: 'hộp carton đóng hàng',
      paa: ['hộp carton đóng hàng giá bao nhiêu'],
      pages: [
        {
          id: 1,
          url: 'https://rival.vn/blog/hop-carton',
          domain: 'rival.vn',
          title: 'Hộp carton đóng hàng giá rẻ | Rival Packaging',
          snippet: null,
          h1: 'Hộp carton đóng hàng',
          position: 1,
          crawlError: null,
          kind: 'news_blog',
          intent: 'informational',
          sections: [
            { tag: 'h2', text: '1. Cách chọn kích thước hộp carton' },
            { tag: 'h2', text: 'Liên hệ' }, // boilerplate -> filtered
          ],
        },
        {
          id: 2,
          url: 'https://rival2.vn/hop-carton-dong-hang',
          domain: 'rival2.vn',
          title: 'Hop carton dong hang',
          snippet: null,
          h1: 'Cách chọn kích thước hộp carton',
          position: 2,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [],
        },
        {
          id: 3,
          url: 'https://topcv.vn/tuyen-dung-dong-goi',
          domain: 'topcv.vn',
          title: 'Tuyển dụng nhân viên kho hộp carton',
          snippet: null,
          h1: 'Tuyển dụng nhân viên kho hộp carton',
          position: 3,
          crawlError: null,
          kind: 'irrelevant',
          intent: null,
          sections: [{ tag: 'h2', text: 'Mô tả công việc nhân viên kho' }],
        },
      ],
      domainKeywords: [
        {
          keyword: 'thùng carton chuyển nhà',
          rankGroup: 4,
          rankAbsolute: 5,
          searchVolume: 1200,
          url: 'https://rival.vn/thung-carton-chuyen-nha',
          title: 'Thùng carton chuyển nhà giá sỉ',
          provider: 'dataforseo',
          fetchedAt: '2026-12-05T00:00:00.000Z',
        },
      ],
    });

    const byKey = new Map(result.map((c) => [c.normalizedKey, c]));

    // Seed merged with both accented & unaccented page hits
    const seed = byKey.get('hop carton dong hang');
    expect(seed).toBeDefined();
    expect(seed!.evidence.length).toBeGreaterThanOrEqual(3);
    expect(seed!.metrics).toEqual([]); // No API metric -> empty, never fabricated

    // Numbered heading merged with unnumbered H1
    const size = byKey.get('cach chon kich thuoc hop carton');
    expect(size).toBeDefined();
    expect(size!.evidence.length).toBe(2);

    // Boilerplate & irrelevant pages excluded
    expect(byKey.has('lien he')).toBe(false);
    expect(byKey.has('mo ta cong viec nhan vien kho')).toBe(false);

    // DataForSEO keyword preserves real metrics + provider + fetchedAt
    const moving = byKey.get('thung carton chuyen nha');
    expect(moving).toBeDefined();
    expect(moving!.metrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'search_volume',
          value: 1200,
          provider: 'dataforseo',
          fetchedAt: '2026-12-05T00:00:00.000Z',
        }),
        expect.objectContaining({
          name: 'rank_group',
          value: 4,
          provider: 'dataforseo',
        }),
      ]),
    );

    // Trailing competitor brand in title ("Rival Packaging") is excluded
    expect(byKey.has('rival packaging')).toBe(false);
  });

  it('filters third-party company/brand names while keeping valid local and generic SEO keywords', () => {
    const result = extractKeywordCandidates({
      seedKeyword: 'hộp carton',
      competitorBrands: ['Gumato'],
      pages: [
        {
          id: 10,
          url: 'https://thunggiaythanhtam.com/hop-carton',
          domain: 'thunggiaythanhtam.com',
          title: 'Hộp carton giá rẻ | Bao bì Thành Tâm',
          snippet: null,
          h1: 'Hộp carton đóng hàng',
          position: 1,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            {
              tag: 'h2',
              text: 'Công ty TNHH công nghệ bao bì giấy Tiến Phát',
            },
            { tag: 'h2', text: 'Mua hộp carton Thành Tâm' },
            { tag: 'h2', text: 'Hộp carton LefoBox giá sỉ' },
            { tag: 'h2', text: 'Hộp carton Gumato' },
            { tag: 'h2', text: 'vietbox.vn' },
            { tag: 'h2', text: 'hộp carton biên hoà' },
            { tag: 'h2', text: 'Công ty sản xuất hộp carton tại Hà Nội' },
            { tag: 'h2', text: 'Xưởng In Hộp Carton Giá Sỉ' },
            { tag: 'h2', text: 'Hộp carton đóng hàng shopee' },
          ],
        },
        {
          id: 11,
          url: 'https://hopcartonbienhoa.vn/top-10-cong-ty-hop-carton',
          domain: 'hopcartonbienhoa.vn',
          title: 'Top 10 công ty sản xuất hộp carton uy tín tại TPHCM',
          snippet: null,
          h1: 'Top 10 công ty sản xuất hộp carton uy tín',
          position: 2,
          crawlError: null,
          kind: 'news_blog',
          intent: 'commercial',
          sections: [
            { tag: 'h2', text: '1. Bao bì giấy Như Phương' },
            { tag: 'h2', text: '2. Hộp carton Magix' },
            { tag: 'h2', text: 'Tiêu chí chọn mua hộp carton chất lượng' },
          ],
        },
      ],
    });

    const keys = new Set(result.map((c) => c.normalizedKey));

    // Competitor names & company legal entities are excluded
    expect(keys.has('cong ty tnhh cong nghe bao bi giay tien phat')).toBe(
      false,
    );
    expect(keys.has('bao bi thanh tam')).toBe(false);
    expect(keys.has('mua hop carton thanh tam')).toBe(false);
    expect(keys.has('hop carton lefobox gia si')).toBe(false);
    expect(keys.has('hop carton gumato')).toBe(false);
    expect(keys.has('vietbox vn')).toBe(false);
    expect(keys.has('bao bi giay nhu phuong')).toBe(false);
    expect(keys.has('hop carton magix')).toBe(false);

    // Valid generic, local, and platform SEO keywords are preserved
    expect(keys.has('hop carton bien hoa')).toBe(true);
    expect(keys.has('cong ty san xuat hop carton tai ha noi')).toBe(true);
    expect(keys.has('xuong in hop carton gia si')).toBe(true);
    expect(keys.has('hop carton dong hang shopee')).toBe(true);
    expect(keys.has('tieu chi chon mua hop carton chat luong')).toBe(true);
  });

  it('filters e-commerce UI chrome and off-topic headings while keeping topical packaging keywords', () => {
    const result = extractKeywordCandidates({
      seedKeyword: 'hộp carton nắp đối',
      pages: [
        {
          id: 20,
          url: 'https://cartongiare.com/products/hop-carton-nap-doi',
          domain: 'cartongiare.com',
          title: 'Hộp carton nắp đối giá rẻ',
          snippet: null,
          h1: 'Hộp carton nắp đối 3 lớp',
          position: 1,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            { tag: 'h2', text: 'Đăng nhập tài khoản' },
            { tag: 'h2', text: 'Khôi phục mật khẩu' },
            { tag: 'h2', text: 'Giỏ hàng của bạn' },
            { tag: 'h2', text: 'Sản phẩm đã xem' },
            { tag: 'h2', text: 'Chính sách bảo mật thông tin' },
            { tag: 'h2', text: 'Ưu đãi thành viên VIP' },
            { tag: 'h2', text: 'Tuyển đại lý toàn quốc' },
            { tag: 'h2', text: 'Thùng carton đóng hàng 3 lớp' },
            { tag: 'h2', text: 'Kích thước hộp carton nắp đối phổ biến' },
          ],
        },
      ],
    });

    const keys = new Set(result.map((c) => c.normalizedKey));

    // Auth/cart/footer UI chrome & off-topic headings are excluded
    expect(keys.has('dang nhap tai khoan')).toBe(false);
    expect(keys.has('khoi phuc mat khau')).toBe(false);
    expect(keys.has('gio hang cua ban')).toBe(false);
    expect(keys.has('san pham da xem')).toBe(false);
    expect(keys.has('chinh sach bao mat thong tin')).toBe(false);
    expect(keys.has('uu dai thanh vien vip')).toBe(false);
    expect(keys.has('tuyen dai ly toan quoc')).toBe(false);

    // Relevant packaging keywords (including hộp <-> thùng synonyms) are preserved
    expect(keys.has('hop carton nap doi')).toBe(true);
    expect(keys.has('hop carton nap doi 3 lop')).toBe(true);
    expect(keys.has('thung carton dong hang 3 lop')).toBe(true);
    expect(keys.has('kich thuoc hop carton nap doi pho bien')).toBe(true);
  });
});

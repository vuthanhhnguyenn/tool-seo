import {
  buildFreeSuggestQueries,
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

    // Unrequested local doorway keywords are excluded when seed has no location
    expect(keys.has('hop carton bien hoa')).toBe(false);
    expect(keys.has('cong ty san xuat hop carton tai ha noi')).toBe(false);

    // Valid generic and platform SEO keywords are preserved
    expect(keys.has('xuong in hop carton gia si')).toBe(true);
    expect(keys.has('hop carton dong hang shopee')).toBe(true);
    expect(keys.has('tieu chi chon mua hop carton chat luong')).toBe(true);
  });

  it('filters Vietnamese province/district location keywords unless explicitly requested in seed (CO-07)', () => {
    const general = extractKeywordCandidates({
      seedKeyword: 'in hộp giấy cứng cao cấp',
      pages: [
        {
          id: 30,
          url: 'https://inhoahiep.vn/in-hop-giay',
          domain: 'inhoahiep.vn',
          title: 'Giá in hộp giấy cứng cao cấp',
          snippet: null,
          h1: 'Giá in hộp giấy cứng cao cấp',
          position: 1,
          crawlError: null,
          kind: 'product',
          intent: 'commercial',
          sections: [
            { tag: 'h2', text: 'Báo giá in hộp giấy cứng cao cấp tại TPHCM' },
            { tag: 'h2', text: 'In bao bì hộp giấy, túi giấy Bình Chánh' },
            { tag: 'h2', text: 'In bao bì hộp giấy, túi giấy Cần Giờ' },
            { tag: 'h2', text: 'In bao bì hộp giấy, túi giấy Nhà Bè' },
            { tag: 'h2', text: 'In hộp giấy cứng Quận 7' },
            { tag: 'h2', text: 'Xưởng in hộp giấy cứng cao cấp theo yêu cầu' },
          ],
        },
      ],
    });
    const generalKeys = new Set(general.map((c) => c.normalizedKey));
    expect(generalKeys.has('bao gia in hop giay cung cao cap tai tphcm')).toBe(
      false,
    );
    expect(generalKeys.has('in bao bi hop giay tui giay binh chanh')).toBe(
      false,
    );
    expect(generalKeys.has('in bao bi hop giay tui giay can gio')).toBe(false);
    expect(generalKeys.has('in bao bi hop giay tui giay nha be')).toBe(false);
    expect(generalKeys.has('in hop giay cung quan 7')).toBe(false);
    expect(generalKeys.has('gia in hop giay cung cao cap')).toBe(true);
    expect(generalKeys.has('xuong in hop giay cung cao cap theo yeu cau')).toBe(
      true,
    );

    // When user explicitly targets a location in seed, keep that matching location only
    const localSeed = extractKeywordCandidates({
      seedKeyword: 'in hộp giấy tại TPHCM',
      pages: [
        {
          id: 31,
          url: 'https://inhoahiep.vn/in-hop-giay-tphcm',
          domain: 'inhoahiep.vn',
          title: 'Báo giá in hộp giấy tại TPHCM',
          snippet: null,
          h1: 'In hộp giấy Hồ Chí Minh giá rẻ',
          position: 1,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            { tag: 'h2', text: 'In hộp giấy tại Hà Nội' },
            { tag: 'h2', text: 'In hộp giấy Bình Chánh' },
          ],
        },
      ],
    });
    const localKeys = new Set(localSeed.map((c) => c.normalizedKey));
    expect(localKeys.has('bao gia in hop giay tai tphcm')).toBe(true);
    expect(localKeys.has('in hop giay ho chi minh gia re')).toBe(true);
    expect(localKeys.has('in hop giay tai ha noi')).toBe(false);
    expect(localKeys.has('in hop giay binh chanh')).toBe(false);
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

  it('filters conflicting box subtypes, own domain, social platforms, SKU/ALL-CAPS brands, and FAQ/boilerplate headings for "Hộp xé mở nhanh"', () => {
    const result = extractKeywordCandidates({
      seedKeyword: 'Hộp xé mở nhanh',
      related: [
        '0 mở',
        '1 hộp xôi bao calo',
        '1 hộp xôi xéo bao nhiêu calo',
        '2 hộp',
        '7 bước nhận xe mới',
        'bể hộp số xe máy',
        'hợp đồng mua bán xe mới nhất',
        'mở hộp bphone 3',
        'mở hộp xe mô hình',
        'xế hộp 7 chỗ',
        'hộp carton xé mở',
        'hộp carton dây kéo giá sỉ',
        'hộp giấy đường xé răng cưa',
      ],
      pages: [
        {
          id: 805,
          url: 'https://hupuna.com/hop-xe-mo-nhanh/',
          domain: 'hupuna.com',
          title: 'Hộp xé mở nhanh (Tear-strip Packaging) - Hupuna Group',
          snippet: null,
          h1: null,
          position: 1,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [],
        },
        {
          id: 806,
          url: 'https://tiktok.com/@shop/video/1',
          domain: 'tiktok.com',
          title: 'Mẹo Mở Hộp Hàng Online Cực Nhanh Bằng Tay | TikTok',
          snippet: null,
          h1: null,
          position: 2,
          crawlError: null,
          kind: 'news_blog',
          intent: 'informational',
          sections: [],
        },
        {
          id: 807,
          url: 'https://v1688.vn/san-pham/hop-carton-xe-mo-day-keo/',
          domain: 'v1688.vn',
          title: 'Hộp Carton Xé Mở Dây Kéo | V1688.vn',
          snippet: null,
          h1: 'Hộp Carton Xé Mở Dây Kéo',
          position: 3,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            { tag: 'h2', text: 'Mô tả' },
            { tag: 'h3', text: 'Đóng hộp nhanh, mở hộp cũng nhanh' },
            { tag: 'h3', text: 'Mở hộp bằng một đường xé, không cần dao kéo' },
            { tag: 'h2', text: 'Hộp carton dây kéo xé mở tiện lợi' },
          ],
        },
        {
          id: 825,
          url: 'https://v1688.vn/san-pham/hop-carton-day-keo-in-mau/',
          domain: 'v1688.vn',
          title: 'Hộp Carton Dây Kéo In Màu | V1688.vn',
          snippet: null,
          h1: 'Hộp Carton Dây Kéo In Màu',
          position: null,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [],
        },
        {
          id: 811,
          url: 'https://vuabaobigiay.vn/hop-giay-cung-nap-mo-hs123',
          domain: 'vuabaobigiay.vn',
          title: 'Hộp Giấy Cứng Nắp Mở HS123 Cao Cấp RECOLOR',
          snippet: null,
          h1: 'Hộp cứng cao cấp nắp mở HC0043 RECOLOR',
          position: 5,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            { tag: 'h3', text: '1 Thông tin chi tiết hộp âm dương nắp rời' },
          ],
        },
        {
          id: 812,
          url: 'https://baobiquocthinh.vn/hop-giay-co-duong-xe-rang-cua',
          domain: 'baobiquocthinh.vn',
          title: 'Mẫu hộp giấy có đường xé răng cưa trưng bày sản phẩm bán lẻ',
          snippet: null,
          h1: 'Mẫu hộp giấy có đường xé răng cưa',
          position: 6,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [
            {
              tag: 'h2',
              text: 'Chất liệu giấy dùng để in hộp giấy có đường xé răng cưa',
            },
          ],
        },
        {
          id: 813,
          url: 'https://innguyenphong.com/hop-giay-nap-roi',
          domain: 'innguyenphong.com',
          title: 'Hộp giấy nắp rời: Bao bì tinh tế chinh phục khách hàng',
          snippet: null,
          h1: 'Hộp giấy nắp rời',
          position: 7,
          crawlError: null,
          kind: 'news_blog',
          intent: 'informational',
          sections: [
            { tag: 'h2', text: 'Hộp Carton Nắp Rời' },
            { tag: 'h3', text: 'Các Dạng Phổ Biến Của Hộp Carton Nắp Rời' },
            { tag: 'h3', text: 'Có thể tùy chỉnh thiết kế hộp không' },
            { tag: 'h3', text: 'Mẫu hộp có sẵn không' },
            { tag: 'h3', text: 'Phân Biệt với Hộp Carton Thông Thường' },
          ],
        },
        {
          id: 821,
          url: 'https://baobithanhtam.vn/hop-am-duong-nap-roi',
          domain: 'baobithanhtam.vn',
          title: 'Hộp Âm Dương Nắp Rời - Nâng Tầm Trải Nghiệm Mở Hộp',
          snippet: null,
          h1: null,
          position: 10,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [],
        },
      ],
    });

    const keys = new Set(result.map((c) => c.normalizedKey));

    // On-topic tear-strip / zipper-box keywords (including 11-14 word strong-qualifier long-tails) are preserved
    expect(keys.has('hop xe mo nhanh')).toBe(true);
    expect(keys.has('hop carton xe mo day keo')).toBe(true);
    expect(keys.has('hop carton day keo in mau')).toBe(true);
    expect(keys.has('hop carton day keo xe mo tien loi')).toBe(true);
    expect(keys.has('mau hop giay co duong xe rang cua')).toBe(true);
    expect(
      keys.has('mau hop giay co duong xe rang cua trung bay san pham ban le'),
    ).toBe(true);
    expect(
      keys.has('chat lieu giay dung de in hop giay co duong xe rang cua'),
    ).toBe(true);

    // Free suggest query expansion builds clean synonym seeds for niche packaging terms
    const suggestQueries = buildFreeSuggestQueries('Hộp xé mở nhanh');
    expect(suggestQueries).toEqual(
      expect.arrayContaining([
        'Hộp xé mở nhanh',
        'hộp carton xé mở',
        'hộp carton dây kéo',
      ]),
    );

    // Off-topic subtypes, own domain, social, SKU/brand, boilerplate, commas, and FAQ headings are rejected
    expect(keys.has('hop xe mo nhanh tear strip packaging')).toBe(false);
    expect(keys.has('meo mo hop hang online cuc nhanh bang tay')).toBe(false);
    expect(keys.has('mo ta')).toBe(false);
    expect(keys.has('dong hop nhanh mo hop cung nhanh')).toBe(false);
    expect(keys.has('hop giay cung nap mo hs123 cao cap recolor')).toBe(false);
    expect(keys.has('hop cung cao cap nap mo hc0043 recolor')).toBe(false);
    expect(keys.has('hop carton nap roi')).toBe(false);
    expect(keys.has('cac dang pho bien cua hop carton nap roi')).toBe(false);
    expect(keys.has('hop am duong nap roi')).toBe(false);
    expect(keys.has('nang tam trai nghiem mo hop')).toBe(false);
    expect(keys.has('co the tuy chinh thiet ke hop khong')).toBe(false);
    expect(keys.has('mau hop co san khong')).toBe(false);
    expect(keys.has('phan biet voi hop carton thong thuong')).toBe(false);

    // Noisy/homograph related suggestions are filtered out while real on-topic suggest queries stay
    expect(keys.has('0 mo')).toBe(false);
    expect(keys.has('1 hop xoi bao calo')).toBe(false);
    expect(keys.has('1 hop xoi xeo bao nhieu calo')).toBe(false);
    expect(keys.has('2 hop')).toBe(false);
    expect(keys.has('7 buoc nhan xe moi')).toBe(false);
    expect(keys.has('be hop so xe may')).toBe(false);
    expect(keys.has('hop dong mua ban xe moi nhat')).toBe(false);
    expect(keys.has('mo hop bphone 3')).toBe(false);
    expect(keys.has('mo hop xe mo hinh')).toBe(false);
    expect(keys.has('xe hop 7 cho')).toBe(false);
    expect(keys.has('hop carton xe mo')).toBe(true);
    expect(keys.has('hop carton day keo gia si')).toBe(true);
    expect(keys.has('hop giay duong xe rang cua')).toBe(true);
  });
});

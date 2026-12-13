import { classifyPageByRules } from './page-classifier';

describe('classifyPageByRules', () => {
  const base = {
    metaDescription: null,
    snippet: null,
    h1: null,
    headings: [] as string[],
    contentExcerpt: null,
    schemaTypes: [] as string[],
    wordCount: 500,
    seedKeyword: 'hộp carton đóng hàng',
  };

  it('classifies a product page with transactional intent', () => {
    const r = classifyPageByRules({
      ...base,
      url: 'https://example.vn/san-pham/hop-carton-20x15x10cm',
      domain: 'example.vn',
      title: 'Mua hộp carton 20x15x10cm giá rẻ',
      h1: 'Hộp carton 20x15x10cm',
      contentExcerpt: 'Giá bán 3.500 VNĐ. Thêm vào giỏ hàng ngay.',
      schemaTypes: ['Product'],
    });
    expect(r.kind).toBe('product');
    expect(r.intent).toBe('transactional');
    expect(r.ambiguous).toBe(false);
    expect(r.confidence).toBeGreaterThanOrEqual(0.75);
  });

  it('classifies a category listing page with commercial intent', () => {
    const r = classifyPageByRules({
      ...base,
      url: 'https://example.vn/danh-muc/hop-carton-ship-cod',
      domain: 'example.vn',
      title: 'Danh mục các loại hộp carton ship COD bảng giá sỉ lẻ',
      schemaTypes: ['CollectionPage'],
    });
    expect(r.kind).toBe('category');
    expect(r.intent).toBe('commercial');
    expect(r.ambiguous).toBe(false);
  });

  it('classifies marketplace per page rather than blindly by domain', () => {
    const listing = classifyPageByRules({
      ...base,
      url: 'https://shopee.vn/Hop-carton-dong-hang-i.123.456',
      domain: 'shopee.vn',
      title: 'Hộp carton đóng hàng ship COD',
    });
    expect(listing.kind).toBe('marketplace');
    expect(listing.intent).toBe('transactional');

    const guide = classifyPageByRules({
      ...base,
      url: 'https://banhang.shopee.vn/blog/cach-dong-goi-hop-carton',
      domain: 'banhang.shopee.vn',
      title: 'Hướng dẫn cách đóng gói hộp carton chuẩn',
    });
    expect(guide.kind).toBe('news_blog');
    expect(guide.intent).toBe('informational');
  });

  it('classifies news/blog guide page with informational intent', () => {
    const r = classifyPageByRules({
      ...base,
      url: 'https://baobi.vn/blog/hop-carton-3-lop-la-gi',
      domain: 'baobi.vn',
      title: 'Hộp carton 3 lớp là gì? Cách chọn đúng loại',
      schemaTypes: ['Article'],
    });
    expect(r.kind).toBe('news_blog');
    expect(r.intent).toBe('informational');
    expect(r.ambiguous).toBe(false);
  });

  it('classifies forum/UGC pages', () => {
    const r = classifyPageByRules({
      ...base,
      url: 'https://voz.vn/t/hoi-cho-mua-hop-carton.12345/',
      domain: 'voz.vn',
      title: 'Mọi người cho hỏi mua hộp carton ở đâu',
    });
    expect(r.kind).toBe('forum_ugc');
  });

  it('classifies irrelevant recruitment or unrelated construction pages', () => {
    const job = classifyPageByRules({
      ...base,
      url: 'https://topcv.vn/viec-lam/nhan-vien-dong-goi',
      domain: 'topcv.vn',
      title: 'Tuyển dụng nhân viên đóng gói',
    });
    expect(job.kind).toBe('irrelevant');
    expect(job.intent).toBeNull();

    const waterproof = classifyPageByRules({
      ...base,
      url: 'https://xaydung.vn/mang-pe-chong-tham',
      domain: 'xaydung.vn',
      title: 'Màng PE chống thấm nhà vệ sinh hiệu quả',
      seedKeyword: 'màng pe quấn hàng',
    });
    expect(waterproof.kind).toBe('irrelevant');
  });

  it('marks pages with missing or conflicting signals as ambiguous', () => {
    const empty = classifyPageByRules({
      ...base,
      url: 'https://random.example/xyz-123',
      domain: 'random.example',
      title: 'Hộp carton',
    });
    expect(empty.kind).toBe('unknown');
    expect(empty.ambiguous).toBe(true);
  });

  it('flags crawled pages whose accented Vietnamese title mismatches the seed keyword (homograph slugs)', () => {
    const shoes = classifyPageByRules({
      ...base,
      seedKeyword: 'hộp giấy đựng đồ ăn',
      url: 'https://www.ketnoiads.com/43/ket-hop-giay-the-thao-voi-quan-jean',
      domain: 'ketnoiads.com',
      title: 'Sự kết hợp quần jean với giày thể thao chuẩn gu theo nhiều phong cách',
      h1: 'Sự kết hợp quần jean với giày thể thao',
    });
    expect(shoes.kind).toBe('irrelevant');

    const pumpkin = classifyPageByRules({
      ...base,
      seedKeyword: 'hộp giấy đựng đồ ăn',
      url: 'https://www.ketnoiads.com/103/an-bi-do-co-giam-can-khong',
      domain: 'ketnoiads.com',
      title: 'Ăn bí đỏ có giảm cân không? 5 cách nấu các ăn bí đỏ giảm cân hiệu quả',
      h1: 'Ăn bí đỏ có giảm cân không?',
    });
    expect(pumpkin.kind).toBe('irrelevant');

    const validBox = classifyPageByRules({
      ...base,
      seedKeyword: 'hộp giấy đựng đồ ăn',
      url: 'https://baobigiay.vn/san-pham/hop-giay-dung-do-an-kraft',
      domain: 'baobigiay.vn',
      title: 'Hộp giấy đựng đồ ăn kraft 750ml chống thấm giá sỉ',
      h1: 'Hộp giấy đựng đồ ăn kraft 750ml',
      schemaTypes: ['Product'],
    });
    expect(validBox.kind).toBe('product');
  });
});

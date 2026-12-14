import {
  classifySitemapUrlBucket,
  extractInternalLinks,
  filterAndScoreSubpages,
  isDirectCompetitorDomain,
  parseRobotsSitemaps,
  parseSitemapIndex,
  parseSitemapUrlset,
  pickDirectCompetitorDomains,
  selectUrlsToCrawl,
} from './sitemap-explorer.service';

describe('sitemap-explorer.service', () => {
  it('excludes marketplaces, news, social, and Hupuna when picking direct competitors', () => {
    expect(isDirectCompetitorDomain('cartongiare.com')).toBe(true);
    expect(isDirectCompetitorDomain('vietbox.vn')).toBe(true);
    expect(isDirectCompetitorDomain('shopee.vn')).toBe(false);
    expect(isDirectCompetitorDomain('hupuna.com')).toBe(false);
    expect(isDirectCompetitorDomain('vi.wikipedia.org')).toBe(false);

    const picked = pickDirectCompetitorDomains(
      [
        { url: 'https://shopee.vn/hop-carton', domain: 'shopee.vn', position: 1 },
        {
          url: 'https://cartongiare.com/collections/hop-carton',
          domain: 'cartongiare.com',
          position: 2,
        },
        {
          url: 'https://vietbox.vn/hop-carton',
          domain: 'vietbox.vn',
          position: 3,
        },
        {
          url: 'https://hupuna.com/hop-carton',
          domain: 'hupuna.com',
          position: 4,
        },
        {
          url: 'https://cartongiare.com/blogs/hop-carton-3-lop',
          domain: 'cartongiare.com',
          position: 5,
        },
      ],
      5,
    );

    expect(picked.map((d) => d.domain)).toEqual([
      'cartongiare.com',
      'vietbox.vn',
    ]);
    expect(picked[0].serpCount).toBe(2);
    expect(picked[0].serpPosition).toBe(2);

    // Must never fall back to marketplaces or electronics mega-chains even if SERP only returns them
    const onlyMarketplaces = pickDirectCompetitorDomains(
      [
        { url: 'https://shopee.vn/tui-chong-soc', domain: 'shopee.vn', position: 1 },
        {
          url: 'https://www.dienmayxanh.com/tui-chong-soc',
          domain: 'dienmayxanh.com',
          position: 2,
        },
      ],
      5,
    );
    expect(onlyMarketplaces).toEqual([]);
  });

  it('parses robots.txt sitemaps, sitemapindex, and urlset entries', () => {
    const robots = `
      User-agent: *
      Disallow: /cart
      Sitemap: https://cartongiare.com/sitemap.xml
    `;
    expect(parseRobotsSitemaps(robots)).toEqual([
      'https://cartongiare.com/sitemap.xml',
    ]);

    const indexXml = `
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://cartongiare.com/sitemap_products_1.xml</loc></sitemap>
        <sitemap><loc>https://cartongiare.com/sitemap_blogs_1.xml</loc></sitemap>
        <sitemap><loc>https://cartongiare.com/sitemap_collections_1.xml</loc></sitemap>
      </sitemapindex>
    `;
    const children = parseSitemapIndex(indexXml);
    expect(children).toHaveLength(3);
    expect(classifySitemapUrlBucket(children[0])).toBe('product');
    expect(classifySitemapUrlBucket(children[1])).toBe('blog');
    expect(classifySitemapUrlBucket(children[2])).toBe('category');

    const urlsetXml = `
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url>
          <loc>https://cartongiare.com/blogs/news/kich-thuoc-hop-carton-dong-hang</loc>
          <lastmod>2026-11-01</lastmod>
        </url>
        <url>
          <loc>https://cartongiare.com/blogs/news/bang-gia-thung-carton-5-lop</loc>
        </url>
        <url>
          <loc>https://cartongiare.com/cart</loc>
        </url>
      </urlset>
    `;
    const entries = parseSitemapUrlset(urlsetXml, 'blog');
    expect(entries).toHaveLength(3);

    const matched = filterAndScoreSubpages(
      entries,
      'cartongiare.com',
      'hộp carton',
      'sitemap',
    );
    expect(matched.map((m) => m.url)).toEqual([
      'https://cartongiare.com/blogs/news/kich-thuoc-hop-carton-dong-hang',
      'https://cartongiare.com/blogs/news/bang-gia-thung-carton-5-lop',
    ]);
    expect(matched[0].relevanceScore).toBeGreaterThan(matched[1].relevanceScore);
  });

  it('extracts internal links as fallback and selects balanced URLs to crawl', () => {
    const html = `
      <a href="/blogs/hop-carton-goi-hang-shopee">Hộp carton gói hàng Shopee</a>
      <a href="/lien-he">Liên hệ</a>
      <a href="https://other.vn/hop-carton">External</a>
    `;
    const links = extractInternalLinks(
      html,
      'https://vietbox.vn/hop-carton',
      'vietbox.vn',
    );
    expect(links).toHaveLength(2);

    const matched = filterAndScoreSubpages(
      links,
      'vietbox.vn',
      'hộp carton',
      'internal_link',
    );
    expect(matched).toHaveLength(1);
    expect(matched[0].title).toBe('Hộp carton gói hàng Shopee');

    const toCrawl = selectUrlsToCrawl(
      [
        {
          domain: 'vietbox.vn',
          serpPosition: 1,
          serpUrl: 'https://vietbox.vn/hop-carton',
          sitemapStatus: 'fallback',
          sitemapUrl: null,
          totalSitemapUrls: 2,
          subpages: matched,
          note: null,
        },
      ],
      7,
      60,
    );
    expect(toCrawl).toEqual([
      'https://vietbox.vn/hop-carton',
      'https://vietbox.vn/blogs/hop-carton-goi-hang-shopee',
    ]);
  });

  it('rejects Vietnamese deaccent homograph false positives in sitemap slugs (hộp/hợp, giấy/giày, đồ/đỏ)', () => {
    const entries = [
      {
        url: 'https://www.ketnoiads.com/43/ket-hop-giay-the-thao-voi-quan-jean',
        lastmod: '2026-10-22',
        bucket: 'other' as const,
      },
      {
        url: 'https://www.ketnoiads.com/103/an-bi-do-co-giam-can-khong',
        lastmod: '2026-10-22',
        bucket: 'other' as const,
      },
      {
        url: 'https://www.ketnoiads.com/san-pham/hop-giay-dung-do-an-kraft-750ml',
        lastmod: '2026-10-22',
        bucket: 'product' as const,
      },
      {
        url: 'https://www.ketnoiads.com/blog/hop-dung-com-giay-kraft-an-toan',
        lastmod: '2026-10-22',
        bucket: 'blog' as const,
      },
    ];

    const matched = filterAndScoreSubpages(
      entries,
      'ketnoiads.com',
      'hộp giấy đựng đồ ăn',
      'sitemap',
    );
    expect(matched.map((m) => m.url)).toEqual([
      'https://www.ketnoiads.com/san-pham/hop-giay-dung-do-an-kraft-750ml',
      'https://www.ketnoiads.com/blog/hop-dung-com-giay-kraft-an-toan',
    ]);
  });

  it('skips local district/province doorway URLs in sitemap unless focus keyword asks for that location', () => {
    const entries = [
      {
        url: 'https://inhoahiep.vn/in-bao-bi-hop-giay-tui-giay-binh-chanh',
        lastmod: null,
        bucket: 'other' as const,
      },
      {
        url: 'https://inhoahiep.vn/in-bao-bi-hop-giay-tui-giay-can-gio',
        lastmod: null,
        bucket: 'other' as const,
      },
      {
        url: 'https://inhoahiep.vn/in-bao-bi-hop-giay-tui-giay-nha-be',
        lastmod: null,
        bucket: 'other' as const,
      },
      {
        url: 'https://inhoahiep.vn/bao-gia-in-hop-giay-cung-cao-cap-tai-tphcm',
        lastmod: null,
        bucket: 'other' as const,
      },
      {
        url: 'https://inhoahiep.vn/gia-in-hop-giay-cung-cao-cap',
        lastmod: null,
        bucket: 'product' as const,
      },
    ];

    const general = filterAndScoreSubpages(
      entries,
      'inhoahiep.vn',
      'in hộp giấy cứng cao cấp',
      'sitemap',
    );
    expect(general.map((m) => m.url)).toEqual([
      'https://inhoahiep.vn/gia-in-hop-giay-cung-cao-cap',
    ]);
  });

  it('rejects deaccented homograph toy/vehicle slugs (hop-kim/xe/mo-cua/mo-hinh) for "hộp xé mở nhanh"', () => {
    const entries = [
      {
        url: 'https://v1688.vn/san-pham/hop-carton-xe-mo-day-keo-nua-cao-nua-rong-dong-my-pham-nho-gon-17-co/',
        lastmod: '2026-10-29',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/hop-carton-day-keo-xe-mo-khong-can-bang-keo-in-mau-dat-lam-cho-shop-2-chat-lieu/',
        lastmod: '2026-10-29',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/hop-giay-co-duong-xe-rang-cua-trung-bay-san-pham/',
        lastmod: '2026-10-29',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/xe-canh-sat-dac-nhiem-hop-kim-coi-den-132-mo-cua-chay-cot-cho-be-trai-dung-cam-hoc-hoi/',
        lastmod: '2026-11-09',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/xe-cuu-hoa-hop-kim-co-lon-phun-nuoc-mo-cua-co-coi-den-cho-be-trai-thoa-suc-vui-choi/',
        lastmod: '2026-11-09',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/xe-bon-tron-xi-mang-hop-kim-cao-cap-mo-duoc-hai-cua-cabin-co-den-pha-am-thanh-song-dong-chay-cot-cho-be/',
        lastmod: '2026-11-09',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/xe-nang-hang-forklift-dau-hop-kim-nang-ha-gia-do-co-hoc-muot-ma-mo-phong-kho-bai-logistics-cho-be-trai/',
        lastmod: '2026-11-09',
        bucket: 'product' as const,
      },
      {
        url: 'https://v1688.vn/san-pham/xe-may-dong-coc-mini-hop-kim-mo-hinh-cong-truong-be-trai-dau-bua-kim-loai-linh-hoat-chay-tron-chiu-va-dap/',
        lastmod: '2026-11-09',
        bucket: 'product' as const,
      },
    ];

    const matched = filterAndScoreSubpages(
      entries,
      'v1688.vn',
      'hộp xé mở nhanh',
      'sitemap',
    );
    expect(matched.map((m) => m.url)).toEqual([
      'https://v1688.vn/san-pham/hop-carton-xe-mo-day-keo-nua-cao-nua-rong-dong-my-pham-nho-gon-17-co/',
      'https://v1688.vn/san-pham/hop-carton-day-keo-xe-mo-khong-can-bang-keo-in-mau-dat-lam-cho-shop-2-chat-lieu/',
      'https://v1688.vn/san-pham/hop-giay-co-duong-xe-rang-cua-trung-bay-san-pham/',
    ]);
  });
});

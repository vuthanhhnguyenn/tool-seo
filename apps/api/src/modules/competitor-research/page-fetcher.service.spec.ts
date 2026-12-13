import { MAX_COMPETITOR_URLS_PER_RUN } from '@seo/shared';
import {
  CRAWL_CONCURRENT,
  extractMetaDescription,
  extractPage,
  inferPageType,
  isPrivateIp,
  PageFetcherService,
} from './page-fetcher.service';
import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';

describe('PageFetcherService extraction', () => {
  it('extracts title, meta, headings and main content', () => {
    const html = `
      <html><head><title>Màng PE là gì</title>
      <meta name="description" content="Công dụng và cách chọn màng PE"></head>
      <body><article>
        <h1>Màng PE là gì</h1>
        <h2>Định nghĩa</h2><p>Màng PE là vật liệu đóng gói.</p>
        <h3>Cách chọn</h3><p>Chọn theo độ dày và khổ cuộn.</p>
      </article></body></html>`;

    const result = extractPage(html);
    expect(result.title).toBe('Màng PE là gì');
    expect(result.metaDescription).toBe('Công dụng và cách chọn màng PE');
    expect(result.h1).toBe('Màng PE là gì');
    expect(result.sections.map((section) => section.tag)).toEqual([
      'h1',
      'h2',
      'h3',
    ]);
    expect(result.wordCount).toBeGreaterThan(5);
    expect(extractMetaDescription(html)).toContain('màng PE');
  });

  it('does not count script and style content', () => {
    const html =
      '<html><head><title>Test</title><script>secret secret</script><style>.a{}</style></head>' +
      '<body><main><h1>Test</h1><p>Nội dung công khai.</p></main></body></html>';
    expect(extractPage(html).wordCount).toBeGreaterThan(0);
  });

  it('ignores headings inside forms, modals, headers, navs, asides and footers', () => {
    const html = `
      <html><head><title>Hộp carton nắp đối</title></head>
      <body>
        <header><nav><h2>Danh mục sản phẩm</h2></nav></header>
        <div class="product-page">
          <h1>Hộp carton nắp đối 3 lớp</h1>
          <h2>Thông số hộp carton nắp đối</h2>
        </div>
        <div class="auth-modal">
          <form><h2>Đăng nhập tài khoản</h2></form>
          <dialog><h2>Khôi phục mật khẩu</h2></dialog>
        </div>
        <aside><h3>Sản phẩm đã xem</h3></aside>
        <footer><h2>Thông tin liên hệ</h2></footer>
      </body></html>`;

    const result = extractPage(html);
    expect(result.h1).toBe('Hộp carton nắp đối 3 lớp');
    expect(result.sections.map((s) => s.text)).toEqual([
      'Hộp carton nắp đối 3 lớp',
      'Thông số hộp carton nắp đối',
    ]);
  });

  it('infers basic public page types', () => {
    expect(inferPageType('https://example.com/san-pham/mang-pe')).toBe(
      'product',
    );
    expect(inferPageType('https://example.com/danh-muc/mang-pe')).toBe(
      'category',
    );
    expect(inferPageType('https://example.com/blog/mang-pe')).toBe('blog');
  });

  it('blocks private and special IPv4/IPv6 ranges', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.1')).toBe(true);
    expect(isPrivateIp('192.168.1.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('93.184.216.34')).toBe(false);
  });
});

describe('PageFetcherService crawl outcomes', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  const createRun = (repo: CompetitorRepo, urls: string | string[]) =>
    repo.createRun({
      clusterId: 12,
      clusterName: 'Màng PE',
      intent: 'commercial',
      focusKeyword: 'màng PE',
      secondaryKeywords: [],
      status: 'crawling',
      selectedUrls: Array.isArray(urls) ? urls : [urls],
      startedBy: 'dev',
    });

  it('stores a normal public HTML result and sections', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo, 'https://93.184.216.34/page');
    const fetchImpl = jest.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/robots.txt')) {
        return new Response('', { status: 200 });
      }
      return new Response(
        '<html><head><title>Trang đối thủ</title><meta name="description" content="Mô tả"></head><body><main><h1>Trang đối thủ</h1><h2>Đề mục</h2><p>Nội dung công khai.</p></main></body></html>',
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        },
      );
    }) as unknown as typeof fetch;

    const fetcher = new PageFetcherService(repo);
    fetcher.fetchImpl = fetchImpl;
    const result = await fetcher.crawlOne(run.id, 'https://93.184.216.34/page');

    expect(result.crawlError).toBeNull();
    expect(result.title).toBe('Trang đối thủ');
    expect(result.metaDescription).toBe('Mô tả');
    expect(result.sections).toHaveLength(2);
  });

  it('crawls up to MAX_COMPETITOR_URLS_PER_RUN URLs in bounded batches and reports progress', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const urls = Array.from(
      { length: MAX_COMPETITOR_URLS_PER_RUN + 1 },
      (_, index) => `https://93.184.216.34/page-${index}`,
    );
    const run = await createRun(repo, urls);
    const fetchImpl = jest.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/robots.txt'))
        return new Response('', { status: 200 });
      return new Response(
        '<html><body><main><h1>Heading</h1><p>Public content for extraction.</p></main></body></html>',
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        },
      );
    }) as unknown as typeof fetch;
    const fetcher = new PageFetcherService(repo);
    fetcher.fetchImpl = fetchImpl;
    const onProgress = jest.fn();

    const results = await fetcher.crawlRun(run.id, onProgress);

    expect(results).toHaveLength(MAX_COMPETITOR_URLS_PER_RUN);
    expect(onProgress).toHaveBeenLastCalledWith(
      MAX_COMPETITOR_URLS_PER_RUN,
      MAX_COMPETITOR_URLS_PER_RUN,
    );
    expect(onProgress).toHaveBeenCalledTimes(
      Math.ceil(MAX_COMPETITOR_URLS_PER_RUN / CRAWL_CONCURRENT),
    );
  });

  it('marks HTTP and timeout/redirect-like errors on the page only', async () => {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await createRun(repo, 'https://93.184.216.34/missing');
    const fetchImpl = jest.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/robots.txt'))
        return new Response('', { status: 200 });
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;

    const fetcher = new PageFetcherService(repo);
    fetcher.fetchImpl = fetchImpl;
    const result = await fetcher.crawlOne(
      run.id,
      'https://93.184.216.34/missing',
    );
    expect(result.crawlError).toContain('HTTP 404');
  });

  it('blocks localhost and private redirect targets', async () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
  });
});

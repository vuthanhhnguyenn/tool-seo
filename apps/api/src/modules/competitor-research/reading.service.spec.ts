import { testMongo } from '../../core/db/testing';
import { CompetitorRepo } from './competitor.repo';
import { extractPage, pageDate, readingText } from './page-fetcher.service';
import {
  groundedUpdates,
  isAuthoritative,
  pickForeign,
  verifiedFacts,
} from './reading';
import { ReadingService } from './reading.service';
import { isReadablePage, topPageUrls } from './sitemap-explorer.service';

describe('reading helpers', () => {
  it('keeps a fact only with a real quote that holds its figures', () => {
    const page = 'The 0201 box has 4 flaps and a wall of 1,200 gsm in total.';
    const quote = '0201 box has 4 flaps and a wall of 1,200 gsm';
    expect(
      verifiedFacts(
        [
          { text: 'Mã 0201 có 4 nắp, giấy 1.200 gsm', quote },
          { text: 'Mã 0201 có 5 nắp', quote },
          { text: 'Mã 0201 rất bền', quote: 'the strongest box of all time' },
        ],
        page,
      ).map((f) => f.text),
    ).toEqual(['Mã 0201 có 4 nắp, giấy 1.200 gsm']);
  });

  it('knows standards bodies from shops', () => {
    expect(isAuthoritative('https://www.fefco.org/a')).toBe(true);
    expect(isAuthoritative('https://moit.gov.vn/a')).toBe(true);
    expect(isAuthoritative('https://education.com/a')).toBe(false);
    expect(isAuthoritative('https://en.wikipedia.org/wiki/Box')).toBe(false);
  });

  it('puts official pages first and leaves room for guides', () => {
    const found = ['a.com', 'iso.org', 'b.com', 'fefco.org', 'ista.org'].map(
      (host) => ({ url: `https://${host}/` }),
    );
    expect(pickForeign(found, 4).map((f) => new URL(f.url).hostname)).toEqual([
      'iso.org',
      'fefco.org',
      'a.com',
      'b.com',
    ]);
  });

  it('keeps a new finding only from a foreign or official page that holds its figures', () => {
    const page = (url: string, origin: 'vn' | 'foreign') =>
      ({
        url,
        origin,
        title: null,
        authoritative: false,
        text: 'In force from 12 August 2026.',
      }) as never;
    const topic = (detail: string, url: string) => ({
      topic: 'Quy định',
      detail,
      sourceUrls: [url],
    });
    expect(
      groundedUpdates(
        [
          topic('Áp dụng từ năm 2026', 'https://a.com/'),
          topic('Áp dụng từ năm 2027', 'https://a.com/'),
          topic('Áp dụng từ năm 2026', 'https://b.vn/'),
        ],
        [page('https://a.com/', 'foreign'), page('https://b.vn/', 'vn')],
      ),
    ).toEqual([topic('Áp dụng từ năm 2026', 'https://a.com/')]);
  });

  it('takes the last day a page gives for itself', () => {
    const now = new Date('2026-12-26T00:00:00Z');
    const html = `<meta property="article:published_time" content="2025-01-02T00:00:00Z">
      <script type="application/ld+json">{"dateModified": "2026-03-04T10:00:00Z","datePublished":"2031-01-01"}</script>`;
    expect(pageDate(html, now)).toBe('2026-03-04');
    expect(pageDate('<p>2026-01-01</p>', now)).toBeNull();
  });

  it('reads every ranking page but marketplaces, videos and files', () => {
    expect(isReadablePage('https://shopee.vn/x')).toBe(false);
    expect(isReadablePage('https://m.facebook.com/x')).toBe(false);
    expect(isReadablePage('https://a.vn/x.pdf')).toBe(false);
    expect(
      topPageUrls([
        { url: 'https://b.vn/2', position: 2 },
        { url: 'https://b.vn/1', position: 1 },
        { url: 'https://b.vn/sitemap', position: null },
      ]),
    ).toEqual(['https://b.vn/1', 'https://b.vn/2']);
  });

  it('turns a page into text with headings, lists and table rows', () => {
    const body = `<p>${'Nội dung dài về thùng carton. '.repeat(60)}</p>`;
    const html = `<html><body><nav>Menu</nav><article><h2>Bảng <b>mã</b></h2>${body}
      <ul><li>Nắp gập</li><li>Nắp gập</li></ul>
      <table><tr><td>0201</td><td>Nắp gập giữa</td></tr></table></article><article>Bài khác</article></body></html>`;
    const text = readingText(html);
    expect(text).toContain('## Bảng mã');
    expect(text.match(/- Nắp gập/g)).toHaveLength(1);
    expect(text).toContain('0201 | Nắp gập giữa');
    expect(text).not.toContain('Menu');
    expect(extractPage(html).wordCount).toBeGreaterThan(100);
  });
});

describe('ReadingService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  beforeEach(async () => {
    mongo = await testMongo();
  });
  afterEach(() => mongo.close());

  const TEXT = `## Mã FEFCO\nMã 0201 có 4 nắp gập. ${'Chữ '.repeat(400)}`;

  async function setup(
    options: { failNotes?: boolean; failSummary?: number } = {},
  ) {
    const repo = new CompetitorRepo(mongo.db, mongo.client);
    const run = await repo.createRun({
      clusterId: null,
      clusterName: 'mã fefco',
      intent: null,
      focusKeyword: 'mã fefco',
      secondaryKeywords: [],
      status: 'analyzing',
      selectedUrls: [],
      startedBy: 'dev',
    });
    await repo.replaceSerpPages(run.id, [
      {
        url: 'https://a.vn/1',
        domain: 'a.vn',
        title: 'A',
        snippet: '',
        position: 1,
      },
      {
        url: 'https://shopee.vn/2',
        domain: 'shopee.vn',
        title: 'S',
        snippet: '',
        position: 2,
      },
    ]);
    const fetchPage = jest.fn((url: string) =>
      url.includes('broken')
        ? Promise.reject(new Error('HTTP 403'))
        : Promise.resolve({
            title: `T ${url}`,
            wordCount: 900,
            contentText: TEXT,
          }),
    );
    const serp = {
      get: jest.fn((_query: string, opts: { market?: string }) =>
        Promise.resolve({
          results:
            opts.market === 'global'
              ? [
                  {
                    url: 'https://fefco.org/code',
                    title: 'Code',
                    snippet: '',
                    position: 1,
                  },
                  {
                    url: 'https://x.vn/en',
                    title: 'VN',
                    snippet: '',
                    position: 2,
                  },
                  {
                    url: 'https://broken.com/a',
                    title: 'B',
                    snippet: '',
                    position: 3,
                  },
                ]
              : [
                  {
                    url: 'https://b.vn/lien-quan',
                    title: 'LQ',
                    snippet: '',
                    position: 1,
                  },
                ],
        }),
      ),
    };
    let summaries = 0;
    const call = jest.fn((o: { task: string; vars: { pages?: string } }) => {
      if (o.task === 'competitor_reading_queries')
        return Promise.resolve({
          related: ['tiêu chuẩn fefco'],
          foreign: ['fefco box codes', 'fefco 0201 standard', 'fefco 2026'],
        });
      if (o.task === 'competitor_reading_notes') {
        if (options.failNotes) return Promise.reject(new Error('hết lượt'));
        const count = o.vars.pages!.match(/=== TRANG/g)!.length;
        return Promise.resolve({
          pages: Array.from({ length: count }, (_, i) => ({
            page: i + 1,
            relevant: true,
            kind: 'guide',
            points: ['Mã 0201 là thùng nắp gập'],
            facts: [
              { text: 'Mã 0201 có 4 nắp', quote: 'Mã 0201 có 4 nắp gập' },
              { text: 'Mã 0201 có 9 nắp', quote: 'không có trong trang này' },
            ],
            questions: [],
            missing: '',
          })),
        });
      }
      if (++summaries <= (options.failSummary ?? 0))
        return Promise.reject(new Error('hết thời gian xử lý'));
      return Promise.resolve({
        searchNeed: 'Hiểu mã',
        mustHave: [{ topic: 'Cách đọc', detail: 'Hai số đầu', pages: [1, 99] }],
        opportunities: [],
        updates: [
          { topic: 'Nắp', detail: 'Mã 0201 có 4 nắp', pages: [2] },
          { topic: 'Nắp', detail: 'Mã 0201 có 9 nắp', pages: [2] },
        ],
        questions: [],
        terms: [],
        conclusion: ['Chọn 0201'],
      });
    });
    const service = new ReadingService(
      repo,
      { fetchPage } as never,
      serp as never,
      { call } as never,
    );
    return { repo, run, service, serp, fetchPage, call };
  }

  it('reads the ranking pages, foreign pages and related ones when Vietnamese pages are few', async () => {
    const { repo, run, service, serp } = await setup();
    const reading = await service.read(run.id);
    expect(reading.thinVietnamese).toBe(true);
    expect(reading.sources.map((s) => [s.url, s.origin, s.read])).toEqual([
      ['https://a.vn/1', 'vn', true],
      ['https://fefco.org/code', 'foreign', true],
      ['https://broken.com/a', 'foreign', false],
      ['https://b.vn/lien-quan', 'vn', true],
    ]);
    // Three foreign searches and one related: what a run can cost.
    expect(serp.get).toHaveBeenCalledTimes(4);
    expect(reading.sources[0].facts).toEqual([
      { text: 'Mã 0201 có 4 nắp', quote: 'Mã 0201 có 4 nắp gập' },
    ]);
    expect(reading.sources[2].error).toBe('HTTP 403');
    expect(reading.synthesis?.mustHave[0].sourceUrls).toEqual([
      'https://a.vn/1',
    ]);
    expect(reading.synthesis?.updates).toEqual([
      {
        topic: 'Nắp',
        detail: 'Mã 0201 có 4 nắp',
        sourceUrls: ['https://fefco.org/code'],
      },
    ]);
    expect(await repo.reading(run.id)).toEqual(reading);
    await repo.deleteRun(run.id);
    expect(await repo.reading(run.id)).toBeNull();
  });

  it('uses the text saved by the crawl instead of fetching the page again', async () => {
    const { repo, run, service, fetchPage } = await setup();
    await repo.saveCrawl(run.id, 'https://a.vn/1', {
      title: 'A',
      metaDescription: null,
      h1: null,
      pageType: 'blog',
      httpStatus: 200,
      wordCount: 700,
      contentText: TEXT,
      crawlError: null,
      fetchedAt: '2026-12-25T00:00:00.000Z',
      sections: [],
    });
    const reading = await service.read(run.id);
    expect(fetchPage).not.toHaveBeenCalledWith('https://a.vn/1');
    expect(reading.sources[0].wordCount).toBe(700);
  });

  it('keeps the list of pages when the AI cannot read them', async () => {
    const { run, service } = await setup({ failNotes: true });
    const reading = await service.read(run.id);
    expect(reading.synthesis).toBeNull();
    expect(reading.sources[0].error).toContain('hết lượt');
  });

  it('sums up with the quick model when the strong one is too slow', async () => {
    const { run, service, call } = await setup({ failSummary: 1 });
    const reading = await service.read(run.id);
    expect(reading.synthesis?.searchNeed).toBe('Hiểu mã');
    expect(call).toHaveBeenLastCalledWith(
      expect.objectContaining({ tier: 'lite' }),
    );
  });

  it('keeps what every page said when no model can sum up', async () => {
    const { repo, run, service } = await setup({ failSummary: 2 });
    await service.read(run.id);
    const saved = await repo.reading(run.id);
    expect(saved?.synthesis?.mustHave[0]).toEqual({
      topic: 'T https://a.vn/1',
      detail: 'Mã 0201 là thùng nắp gập',
      sourceUrls: ['https://a.vn/1'],
    });
    expect(saved?.synthesis?.opportunities).toHaveLength(1);
    expect((await repo.run(run.id))?.notes[0]).toContain('chưa tổng hợp được');
  });
});

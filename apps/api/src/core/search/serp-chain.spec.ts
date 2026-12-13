import { SuggestClient } from './suggest.client';
import { SearchError } from './geekflare.client';
import { SerpChainClient } from './serp-chain.client';
import { SerperClient } from './serper.client';
import { BrightDataClient } from './brightdata.client';

const hit = {
  results: [{ url: 'https://a.com', title: 't', snippet: 's', position: 1 }],
  creditsLeft: null,
};
const stub = (search: () => Promise<typeof hit>) => ({
  search,
  related: jest.fn(),
});

describe('SerpChainClient', () => {
  it('skips a provider with no key and uses the next', async () => {
    const chain = new SerpChainClient([
      stub(() => Promise.reject(new SearchError('NO_KEY', 'x'))),
      stub(() => Promise.resolve(hit)),
    ]);
    expect((await chain.search('q')).results).toHaveLength(1);
  });

  it('falls through on no credit and reports the real failure if all fail', async () => {
    const chain = new SerpChainClient([
      stub(() => Promise.reject(new SearchError('NO_CREDIT', 'hết'))),
      stub(() => Promise.reject(new SearchError('NO_KEY', 'x'))),
    ]);
    await expect(chain.search('q')).rejects.toMatchObject({
      code: 'NO_CREDIT',
    });
  });

  it('does not swallow unexpected errors', async () => {
    const chain = new SerpChainClient([
      stub(() => Promise.reject(new TypeError('bug'))),
      stub(() => Promise.resolve(hit)),
    ]);
    await expect(chain.search('q')).rejects.toBeInstanceOf(TypeError);
  });
});

describe('SerperClient', () => {
  it('maps organic, PAA and related', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          organic: [
            { link: 'https://a.com', title: 't', snippet: 's', position: 1 },
            { link: '/goto', title: 'x', position: 2 },
          ],
          peopleAlsoAsk: [{ question: 'q?' }],
          relatedSearches: [{ query: 'r' }],
        }),
      ),
    );
    const c = new SerperClient('k', fetchImpl as unknown as typeof fetch);
    expect((await c.search('a')).results).toEqual([
      { url: 'https://a.com', title: 't', snippet: 's', position: 1 },
    ]);
    fetchImpl.mockResolvedValue(
      new Response(
        JSON.stringify({
          peopleAlsoAsk: [{ question: 'q?' }],
          relatedSearches: [{ query: 'r' }],
        }),
      ),
    );
    expect(await c.related('a')).toMatchObject({
      questions: ['q?'],
      related: ['r'],
    });
    expect(fetchImpl.mock.calls[0][1].headers).toMatchObject({
      'X-API-KEY': 'k',
    });
  });

  it('reports no credit on 400 "Not enough credits"', async () => {
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(new Response('Not enough credits', { status: 400 }));
    await expect(
      new SerperClient('k', fetchImpl as unknown as typeof fetch).search('a'),
    ).rejects.toMatchObject({ code: 'NO_CREDIT' });
  });

  it('needs a key', async () => {
    await expect(new SerperClient('').search('a')).rejects.toMatchObject({
      code: 'NO_KEY',
    });
  });
});

describe('BrightDataClient', () => {
  it('maps the parsed answer', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          organic: [
            { link: 'https://a.com', title: 't', description: 's', rank: 1 },
          ],
          people_also_ask: [{ question: 'q?' }],
          related: [{ text: 'r' }],
        }),
      ),
    );
    const c = new BrightDataClient(
      'k',
      'z',
      fetchImpl as unknown as typeof fetch,
    );
    expect((await c.search('a b')).results[0]).toMatchObject({
      url: 'https://a.com',
      snippet: 's',
      position: 1,
    });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(body.zone).toBe('z');
    expect(body.url).toContain('brd_json=1');
    expect(body.url).toContain('gl=vn');
  });

  it('needs key and zone', async () => {
    await expect(
      new BrightDataClient('k', '').search('a'),
    ).rejects.toMatchObject({
      code: 'NO_KEY',
    });
  });
});

describe('SuggestClient Serper fallback', () => {
  const reply = (fn: (url: string) => Response) =>
    jest.fn((url: string) => Promise.resolve(fn(url)));

  it('asks Serper only when Google did not answer', async () => {
    const fetchImpl = reply((url) =>
      url.includes('serper')
        ? new Response(
            JSON.stringify({ suggestions: [{ value: 'Thùng  Carton 3 lớp' }] }),
          )
        : url.includes('google.com')
          ? new Response('', { status: 429 })
          : new Response(JSON.stringify(['q', ['x']])),
    );
    const c = new SuggestClient(null, fetchImpl as never, Date.now, 'k');
    expect(await c.query('thùng carton', { serperBudget: { remaining: 1 } })).toEqual({
      google: ['thùng carton 3 lớp'],
      ddg: ['x'],
    });
  });

  it('does not spend a credit when Google answers or no key', async () => {
    const ok = reply((url) =>
      url.includes('serper')
        ? new Response('{}')
        : new Response(JSON.stringify(['q', ['a']])),
    );
    await new SuggestClient(null, ok as never, Date.now, 'k').query('q');
    expect(ok.mock.calls.some(([u]) => u.includes('serper'))).toBe(false);
    const down = reply(() => new Response('', { status: 429 }));
    const r = await new SuggestClient(null, down as never).query('q');
    expect(r).toEqual({ google: null, ddg: null });
  });
});

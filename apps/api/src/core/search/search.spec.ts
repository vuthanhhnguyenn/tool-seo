import { GeekflareClient } from './geekflare.client';
import { SerpService, type SerpStore } from './serp.service';

const KEY = 'secret-key';
const ok = (data: unknown, left = '100') =>
  new Response(JSON.stringify({ apiStatus: 'success', data }), {
    status: 201,
    headers: { 'x-geekflare-credits-remaining': left },
  });
const fail = (status = 500, left = '100') =>
  new Response(JSON.stringify({ message: `bad ${KEY}` }), {
    status,
    headers: { 'x-geekflare-credits-remaining': left },
  });
const row = (n: number) => ({
  url: `https://a.com/${n}`,
  title: `t${n}`,
  snippet: 's',
  position: n,
});

function make(...replies: Response[]) {
  const fetchImpl = jest.fn<Promise<Response>, [string, RequestInit]>();
  for (const r of replies) fetchImpl.mockResolvedValueOnce(r);
  let now = 0;
  const slept: number[] = [];
  const client = new GeekflareClient(
    KEY,
    fetchImpl as unknown as typeof fetch,
    () => now,
    (ms) => {
      slept.push(ms);
      now += ms;
      return Promise.resolve();
    },
  );
  return { client, fetchImpl, slept };
}

describe('GeekflareClient', () => {
  it('asks for 20 Vietnamese results and drops results without url', async () => {
    const { client, fetchImpl } = make(
      ok([
        row(1),
        { title: 'x', position: 2 },
        { url: '/goto?url=abc', position: 3 },
      ]),
    );
    const r = await client.search('thùng carton');
    expect(r.results).toEqual([row(1)]);
    expect(r.creditsLeft).toBe(100);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.geekflare.com/search');
    expect(init.headers).toMatchObject({ 'x-api-key': KEY });
    expect(JSON.parse(init.body as string)).toEqual({
      query: 'thùng carton',
      location: 'vn',
      limit: 20,
    });
  });

  it('retries 500 up to 3 times then fails without leaking the key', async () => {
    const { client, fetchImpl } = make(fail(), fail(), fail());
    const err = (await client.search('a').catch((e: unknown) => e)) as Error;
    expect(err).toMatchObject({ code: 'FAILED' });
    expect(err.message).not.toContain(KEY);
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it('stops at once when credits are gone', async () => {
    for (const reply of [fail(402), fail(500, '0')]) {
      const { client, fetchImpl } = make(reply);
      await expect(client.search('a')).rejects.toMatchObject({
        code: 'NO_CREDIT',
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });

  it('spaces calls at least one second apart', async () => {
    const { client, slept } = make(ok([]), ok([]));
    await client.search('a');
    await client.search('b');
    expect(slept).toEqual([1000]);
  });

  it('reads related questions with one attempt only', async () => {
    const good = make(
      ok({ people_also_ask: [{ question: 'Q?' }], related: [{ text: 'r' }] }),
    );
    await expect(good.client.related('a')).resolves.toMatchObject({
      questions: ['Q?'],
      related: ['r'],
    });
    expect(
      JSON.parse(good.fetchImpl.mock.calls[0][1].body as string),
    ).toMatchObject({ serp: true });
    const empty = make(ok({}));
    await expect(empty.client.related('a')).resolves.toMatchObject({
      questions: [],
      related: [],
    });
    const bad = make(fail(), ok({}));
    await expect(bad.client.related('a')).rejects.toMatchObject({
      code: 'FAILED',
    });
    expect(bad.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('refuses to call without a key', async () => {
    await expect(new GeekflareClient('').search('a')).rejects.toMatchObject({
      code: 'NO_KEY',
    });
  });
});

function memory(): SerpStore {
  const map = new Map<string, { results: never[]; fetchedAt: string }>();
  return {
    read: (k) => map.get(k),
    write: (k, v) => void map.set(k, v as never),
  };
}

describe('SerpService', () => {
  const DAY = 86_400_000;
  function service() {
    let now = Date.parse('2026-12-04T00:00:00Z');
    const search = jest.fn().mockResolvedValue({
      results: [row(1)],
      creditsLeft: 9,
    });
    const s = new SerpService({ search } as never, memory(), () => now);
    return { s, search, wait: (days: number) => (now += days * DAY) };
  }

  it('reuses the cache for the same keyword typed differently', async () => {
    const { s, search } = service();
    await s.get('Thùng  Carton');
    const again = await s.get('thùng carton'.normalize('NFD'));
    expect(again.cached).toBe(true);
    expect(search).toHaveBeenCalledTimes(1);
    expect(s.isFresh('thùng carton')).toBe(true);
    expect(s.isFresh('thung carton')).toBe(false);
  });

  it('fetches again after 30 days', async () => {
    const { s, search, wait } = service();
    await s.get('a');
    wait(31);
    expect(s.isFresh('a')).toBe(false);
    await s.get('a');
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('caches nothing when the search fails', async () => {
    const { s, search } = service();
    search.mockRejectedValueOnce(new Error('x'));
    await expect(s.get('a')).rejects.toThrow('x');
    expect(s.isFresh('a')).toBe(false);
  });
});

describe('GeekflareClient pacing', () => {
  it('keeps calls made at the same time one second apart', async () => {
    const waits: number[] = [];
    const ok = () =>
      Promise.resolve(
        new Response(JSON.stringify({ apiStatus: 'success', data: [] })),
      );
    const client = new GeekflareClient(
      'k',
      jest.fn(ok),
      () => 0,
      (ms) => {
        waits.push(ms);
        return Promise.resolve();
      },
    );
    await Promise.all([
      client.search('a'),
      client.search('b'),
      client.search('c'),
    ]);
    expect(waits).toEqual([1000, 2000]);
  });
});

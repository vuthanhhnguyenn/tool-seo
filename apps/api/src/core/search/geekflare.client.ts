// Geekflare search API. Costs 2 credits per successful call; failed calls are free.
import { z } from 'zod';

const URL_SEARCH = 'https://api.geekflare.com/search';
const ATTEMPTS = 3;
const GAP_MS = 1000;

export type SerpResult = {
  url: string;
  title: string;
  snippet: string;
  position: number;
};

/** `vn` is Google Việt Nam; `global` is Google in English, for foreign sources. */
export type SearchMarket = 'vn' | 'global';

export class SearchError extends Error {
  constructor(
    readonly code: 'NO_CREDIT' | 'FAILED' | 'NO_KEY',
    message: string,
  ) {
    super(message);
  }
}

/** Some answers carry Google redirect paths ("/goto?url=...") instead of a page. */
export const isPage = (url: string) => /^https?:\/\//i.test(url);

const organic = z.array(
  z.object({
    url: z.string().default(''),
    title: z.string().default(''),
    snippet: z.string().default(''),
    position: z.number().default(0),
  }),
);
const serpData = z.object({
  people_also_ask: z.array(z.object({ question: z.string() })).default([]),
  related: z.array(z.object({ text: z.string() })).default([]),
});

export class GeekflareClient {
  private last = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  private async post(
    body: object,
    attempts: number,
    timeoutMs = 90_000,
  ): Promise<{ data: unknown; creditsLeft: number | null }> {
    if (!this.apiKey.trim())
      throw new SearchError('NO_KEY', 'Chưa có GEEKFLARE_API_KEY');
    let reason = '';
    for (let attempt = 0; attempt < attempts; attempt++) {
      // The slot is taken before waiting, so calls made at the same time stay a second apart.
      const start = Math.max(this.now(), this.last + GAP_MS);
      this.last = start;
      const wait = start - this.now();
      if (wait > 0) await this.sleep(wait);
      let res: Response;
      try {
        res = await this.fetchImpl(URL_SEARCH, {
          method: 'POST',
          headers: {
            'x-api-key': this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        reason = 'không kết nối được';
        continue;
      }
      const header = res.headers.get('x-geekflare-credits-remaining');
      const creditsLeft = header === null ? null : Number(header);
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as {
          apiStatus?: string;
          data?: unknown;
        } | null;
        if (json?.apiStatus === 'success')
          return { data: json.data, creditsLeft };
        reason = 'câu trả lời không đọc được';
        continue;
      }
      if (res.status === 402 || creditsLeft === 0)
        throw new SearchError('NO_CREDIT', 'Đã hết điểm tìm kiếm');
      // The body is not copied into the message: it may echo the key.
      reason = `HTTP ${res.status}`;
    }
    throw new SearchError('FAILED', `Tra cứu lỗi: ${reason}`);
  }

  async search(
    query: string,
    market: SearchMarket = 'vn',
  ): Promise<{ results: SerpResult[]; creditsLeft: number | null }> {
    const { data, creditsLeft } = await this.post(
      { query, location: market === 'global' ? 'us' : 'vn', limit: 20 },
      ATTEMPTS,
    );
    const results = organic.parse(data).filter((r) => isPage(r.url));
    return { results, creditsLeft };
  }

  /** "People also ask" and related searches. This mode often fails, so it is tried once. */
  async related(query: string): Promise<{
    questions: string[];
    related: string[];
    creditsLeft: number | null;
  }> {
    const { data, creditsLeft } = await this.post(
      { query, location: 'vn', serp: true },
      1,
      15_000,
    );
    const d = serpData.parse(data);
    return {
      questions: d.people_also_ask.map((x) => x.question),
      related: d.related.map((x) => x.text),
      creditsLeft,
    };
  }
}

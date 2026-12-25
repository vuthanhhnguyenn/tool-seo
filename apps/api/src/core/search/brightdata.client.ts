// Bright Data SERP API (sync request, parsed JSON). Billed per successful call.
import { z } from 'zod';
import {
  isPage,
  SearchError,
  type SearchMarket,
  type SerpResult,
} from './geekflare.client';

const URL_REQUEST = 'https://api.brightdata.com/request';
const ATTEMPTS = 2;

const answer = z.object({
  organic: z
    .array(
      z.object({
        link: z.string().default(''),
        title: z.string().default(''),
        description: z.string().default(''),
        rank: z.number().default(0),
      }),
    )
    .default([]),
  people_also_ask: z.array(z.object({ question: z.string() })).default([]),
  related: z.array(z.object({ text: z.string() })).default([]),
});

export class BrightDataClient {
  constructor(
    private readonly apiKey: string,
    private readonly zone: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async post(
    attempts: number,
    query: string,
    timeoutMs = 60_000,
    market: SearchMarket = 'vn',
  ) {
    if (!this.apiKey.trim() || !this.zone.trim())
      throw new SearchError(
        'NO_KEY',
        'Chưa có BRIGHTDATA_API_KEY hoặc BRIGHTDATA_ZONE',
      );
    const url = `https://www.google.com/search?${new URLSearchParams({
      q: query,
      gl: market === 'global' ? 'us' : 'vn',
      hl: market === 'global' ? 'en' : 'vi',
      brd_json: '1',
    })}`;
    let reason = '';
    for (let attempt = 0; attempt < attempts; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(URL_REQUEST, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ zone: this.zone, url, format: 'raw' }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        reason = 'không kết nối được';
        continue;
      }
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const parsed = answer.safeParse(json);
        if (parsed.success) return parsed.data;
        reason = 'câu trả lời không đọc được';
        continue;
      }
      if (res.status === 402 || res.status === 403)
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
    const d = await this.post(ATTEMPTS, query, undefined, market);
    const results = d.organic
      .map((r) => ({
        url: r.link,
        title: r.title,
        snippet: r.description,
        position: r.rank,
      }))
      .filter((r) => isPage(r.url));
    return { results, creditsLeft: null };
  }

  async related(query: string): Promise<{
    questions: string[];
    related: string[];
    creditsLeft: number | null;
  }> {
    const d = await this.post(1, query, 30_000);
    return {
      questions: d.people_also_ask.map((x) => x.question),
      related: d.related.map((x) => x.text),
      creditsLeft: null,
    };
  }
}

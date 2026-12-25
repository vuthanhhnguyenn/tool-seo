// Serper.dev Google search API. One credit per call; people-also-ask and related come in the same answer.
import { z } from 'zod';
import {
  isPage,
  SearchError,
  type SearchMarket,
  type SerpResult,
} from './geekflare.client';

const URL_SEARCH = 'https://google.serper.dev/search';
const URL_IMAGES = 'https://google.serper.dev/images';
const ATTEMPTS = 3;

const answer = z.object({
  organic: z
    .array(
      z.object({
        link: z.string().default(''),
        title: z.string().default(''),
        snippet: z.string().default(''),
        position: z.number().default(0),
      }),
    )
    .default([]),
  peopleAlsoAsk: z.array(z.object({ question: z.string() })).default([]),
  relatedSearches: z.array(z.object({ query: z.string() })).default([]),
});

const imageAnswer = z.object({
  images: z.array(
    z.object({
      title: z.string().default(''),
      imageUrl: z.string().default(''),
      thumbnailUrl: z.string().default(''),
      domain: z.string().default(''),
      link: z.string().default(''),
    }),
  ),
});

export class SerperClient {
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async post<T = z.infer<typeof answer>>(
    attempts: number,
    query: string,
    timeoutMs = 30_000,
    url = URL_SEARCH,
    schema: z.ZodType<T> = answer as unknown as z.ZodType<T>,
    num = 20,
    market: SearchMarket = 'vn',
  ): Promise<T> {
    if (!this.apiKey.trim())
      throw new SearchError('NO_KEY', 'Chưa có SERPER_API_KEY');
    let reason = '';
    for (let attempt = 0; attempt < attempts; attempt++) {
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'X-API-KEY': this.apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            q: query,
            gl: market === 'global' ? 'us' : 'vn',
            hl: market === 'global' ? 'en' : 'vi',
            num,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch {
        reason = 'không kết nối được';
        continue;
      }
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const parsed = schema.safeParse(json);
        if (parsed.success) return parsed.data;
        reason = 'câu trả lời không đọc được';
        continue;
      }
      // Serper answers 400 "Not enough credits" when the balance is empty.
      if (res.status === 402 || res.status === 403)
        throw new SearchError('NO_CREDIT', 'Đã hết điểm tìm kiếm');
      if (res.status === 400) {
        const text = await res.text().catch(() => '');
        if (/credit/i.test(text))
          throw new SearchError('NO_CREDIT', 'Đã hết điểm tìm kiếm');
      }
      // The body is not copied into the message: it may echo the key.
      reason = `HTTP ${res.status}`;
    }
    throw new SearchError('FAILED', `Tra cứu lỗi: ${reason}`);
  }

  async search(
    query: string,
    market: SearchMarket = 'vn',
  ): Promise<{ results: SerpResult[]; creditsLeft: number | null }> {
    const d = await this.post(
      ATTEMPTS,
      query,
      undefined,
      undefined,
      undefined,
      undefined,
      market,
    );
    const results = d.organic
      .map((r) => ({
        url: r.link,
        title: r.title,
        snippet: r.snippet,
        position: r.position,
      }))
      .filter((r) => isPage(r.url));
    return { results, creditsLeft: null };
  }

  async images(query: string) {
    const { images } = await this.post(
      1,
      query,
      15_000,
      URL_IMAGES,
      imageAnswer,
      10,
    );
    return images.map((i) => ({
      url: i.imageUrl,
      previewUrl: i.thumbnailUrl || i.imageUrl,
      title: i.title,
      domain:
        i.domain || (URL.canParse(i.link) ? new URL(i.link).hostname : ''),
      pageUrl: i.link,
    }));
  }

  async related(query: string): Promise<{
    questions: string[];
    related: string[];
    creditsLeft: number | null;
  }> {
    const d = await this.post(1, query, 15_000);
    return {
      questions: d.peopleAlsoAsk.map((x) => x.question),
      related: d.relatedSearches.map((x) => x.query),
      creditsLeft: null,
    };
  }
}

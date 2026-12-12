// Search suggestions from Google and DuckDuckGo. Both are undocumented web endpoints:
// they can change or refuse at any time, so a failed source is reported, never invented.
import { z } from 'zod';

export type SuggestSource = 'google' | 'ddg';
/** null: that source did not answer. */
export type SuggestAnswer = Record<SuggestSource, string[] | null>;
type Saved = { items: string[]; fetchedAt: string };
export type SuggestStore = {
  read(key: string): Promise<Saved | undefined>;
  write(key: string, value: Saved): Promise<void>;
};

const URLS: Record<SuggestSource, string> = {
  google:
    'https://suggestqueries.google.com/complete/search?client=firefox&hl=vi&gl=VN&ie=utf-8&oe=utf-8&q=',
  ddg: 'https://duckduckgo.com/ac/?type=list&kl=vn-vi&q=',
};
const SERPER_AUTOCOMPLETE = 'https://google.serper.dev/autocomplete';
const serperSuggestions = z.object({
  suggestions: z.array(z.object({ value: z.string() })).default([]),
});
const FRESH_MS = 7 * 86_400_000;
const TIMEOUT_MS = 5000;
const ATTEMPTS = 2;

const tuple = z.tuple([z.string(), z.array(z.string())]).rest(z.unknown());
const phrases = z.array(z.object({ phrase: z.string() }));
const tidy = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

export function parseSuggestions(body: unknown): string[] {
  const asTuple = tuple.safeParse(body);
  const list = asTuple.success
    ? asTuple.data[1]
    : phrases.parse(body).map((x) => x.phrase);
  return list.map(tidy).filter(Boolean);
}

export class SuggestClient {
  constructor(
    private readonly store: SuggestStore | null = null,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly serperKey = '',
  ) {}

  async query(q: string): Promise<SuggestAnswer> {
    const [google, ddg] = await Promise.all([
      this.one('google', tidy(q)),
      this.one('ddg', tidy(q)),
    ]);
    // Serper autocomplete costs a credit, so it only stands in when Google itself did not answer.
    return { google: google ?? (await this.viaSerper(tidy(q))), ddg };
  }

  private async viaSerper(query: string): Promise<string[] | null> {
    if (!this.serperKey.trim()) return null;
    const key = `suggest:serper:${query}`;
    const hit = await this.store?.read(key);
    if (hit && this.now() - Date.parse(hit.fetchedAt) < FRESH_MS)
      return hit.items;
    try {
      const res = await this.fetchImpl(SERPER_AUTOCOMPLETE, {
        method: 'POST',
        headers: {
          'X-API-KEY': this.serperKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, gl: 'vn', hl: 'vi' }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) return null;
      const body = serperSuggestions.parse(await res.json());
      const items = body.suggestions.map((x) => tidy(x.value)).filter(Boolean);
      await this.store?.write(key, {
        items,
        fetchedAt: new Date(this.now()).toISOString(),
      });
      return items;
    } catch {
      return null;
    }
  }

  private async one(
    source: SuggestSource,
    query: string,
  ): Promise<string[] | null> {
    const key = `suggest:${source}:${query}`;
    const hit = await this.store?.read(key);
    if (hit && this.now() - Date.parse(hit.fetchedAt) < FRESH_MS)
      return hit.items;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      try {
        const res = await this.fetchImpl(
          URLS[source] + encodeURIComponent(query),
          {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(TIMEOUT_MS),
          },
        );
        if (!res.ok) continue;
        const items = parseSuggestions(await res.json());
        await this.store?.write(key, {
          items,
          fetchedAt: new Date(this.now()).toISOString(),
        });
        return items;
      } catch {
        // Tried once more, then reported as unavailable.
      }
    }
    return null;
  }
}

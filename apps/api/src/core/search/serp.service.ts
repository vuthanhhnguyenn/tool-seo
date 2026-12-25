import {
  type GeekflareClient,
  isPage,
  type SearchMarket,
  type SerpResult,
} from './geekflare.client';

const FRESH_MS = 30 * 86_400_000;

export type SerpEntry = { results: SerpResult[]; fetchedAt: string };
export interface SerpStore {
  read(key: string): Promise<SerpEntry | undefined>;
  write(key: string, entry: SerpEntry): Promise<void>;
}

/** Accents stay: Google answers differ with and without them. English searches keep their own entries. */
export const cacheKey = (q: string, market: SearchMarket = 'vn') =>
  (market === 'global' ? '[en] ' : '') +
  q.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ');

/** Search with a 30 day cache, so a keyword is paid for once. */
export class SerpService {
  creditsLeft: number | null = null;

  constructor(
    private readonly client: Pick<GeekflareClient, 'search' | 'related'>,
    private readonly store: SerpStore,
    private readonly now: () => number = Date.now,
  ) {}

  private async fresh(
    query: string,
    market: SearchMarket = 'vn',
  ): Promise<SerpEntry | undefined> {
    const hit = await this.store.read(cacheKey(query, market));
    if (!hit || this.now() - Date.parse(hit.fetchedAt) > FRESH_MS)
      return undefined;
    return { ...hit, results: hit.results.filter((r) => isPage(r.url)) };
  }

  async isFresh(query: string): Promise<boolean> {
    return (await this.fresh(query)) !== undefined;
  }

  /** Cached results only; never spends credits. */
  async peek(query: string): Promise<SerpResult[] | undefined> {
    return (await this.fresh(query))?.results;
  }

  async get(
    query: string,
    options?: { minResults?: number; market?: SearchMarket },
  ): Promise<SerpEntry & { cached: boolean }> {
    const minResults = options?.minResults ?? 0;
    const market = options?.market ?? 'vn';
    const hit = await this.fresh(query, market);
    if (hit && hit.results.length >= minResults) {
      return { ...hit, cached: true };
    }
    try {
      const { results, creditsLeft } = await this.client.search(query, market);
      this.creditsLeft = creditsLeft;
      const filtered = results.filter((r) => isPage(r.url));
      if (hit && filtered.length <= hit.results.length) {
        return { ...hit, cached: true };
      }
      const entry = {
        results: filtered,
        fetchedAt: new Date(this.now()).toISOString(),
      };
      await this.store.write(cacheKey(query, market), entry);
      return { ...entry, cached: false };
    } catch (error) {
      if (hit && hit.results.length > 0) return { ...hit, cached: true };
      throw error;
    }
  }

  async related(query: string) {
    const r = await this.client.related(query);
    this.creditsLeft = r.creditsLeft;
    return r;
  }
}

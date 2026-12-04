import {
  type GeekflareClient,
  isPage,
  type SerpResult,
} from './geekflare.client';

const FRESH_MS = 30 * 86_400_000;

export type SerpEntry = { results: SerpResult[]; fetchedAt: string };
export interface SerpStore {
  read(key: string): SerpEntry | undefined;
  write(key: string, entry: SerpEntry): void;
}

/** Accents stay: Google answers differ with and without them. */
export const cacheKey = (q: string) =>
  q.normalize('NFC').toLowerCase().trim().replace(/\s+/g, ' ');

/** Search with a 30 day cache, so a keyword is paid for once. */
export class SerpService {
  creditsLeft: number | null = null;

  constructor(
    private readonly client: Pick<GeekflareClient, 'search' | 'related'>,
    private readonly store: SerpStore,
    private readonly now: () => number = Date.now,
  ) {}

  private fresh(query: string): SerpEntry | undefined {
    const hit = this.store.read(cacheKey(query));
    if (!hit || this.now() - Date.parse(hit.fetchedAt) > FRESH_MS)
      return undefined;
    return { ...hit, results: hit.results.filter((r) => isPage(r.url)) };
  }

  isFresh(query: string): boolean {
    return this.fresh(query) !== undefined;
  }

  /** Cached results only; never spends credits. */
  peek(query: string): SerpResult[] | undefined {
    return this.fresh(query)?.results;
  }

  async get(query: string): Promise<SerpEntry & { cached: boolean }> {
    const hit = this.fresh(query);
    if (hit) return { ...hit, cached: true };
    const { results, creditsLeft } = await this.client.search(query);
    this.creditsLeft = creditsLeft;
    const entry = { results, fetchedAt: new Date(this.now()).toISOString() };
    this.store.write(cacheKey(query), entry);
    return { ...entry, cached: false };
  }

  async related(query: string) {
    const r = await this.client.related(query);
    this.creditsLeft = r.creditsLeft;
    return r;
  }
}

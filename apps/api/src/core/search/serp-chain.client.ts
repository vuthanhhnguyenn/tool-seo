import { SearchError } from './geekflare.client';
import type { GeekflareClient, SearchMarket } from './geekflare.client';

type SerpClient = Pick<GeekflareClient, 'search' | 'related'>;

/** Tries providers in order; a provider with no key, no credit or a failure hands over to the next. */
export class SerpChainClient implements SerpClient {
  constructor(private readonly clients: SerpClient[]) {}

  private async run<T>(call: (c: SerpClient) => Promise<T>): Promise<T> {
    let last: SearchError | undefined;
    for (const client of this.clients) {
      try {
        return await call(client);
      } catch (error) {
        if (!(error instanceof SearchError)) throw error;
        // Keep the most telling error: a real failure beats a missing key.
        if (!last || last.code === 'NO_KEY' || error.code !== 'NO_KEY')
          last = error;
      }
    }
    throw last ?? new SearchError('NO_KEY', 'Chưa cấu hình GEEKFLARE_API_KEY');
  }

  search(query: string, market: SearchMarket = 'vn') {
    return this.run((c) => c.search(query, market));
  }

  related(query: string) {
    return this.run((c) => c.related(query));
  }
}

import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import type { WebImage } from '@seo/shared';
import { ENV, type Env } from '../../core/config/env';
import { SearchError, isPage } from '../../core/search/geekflare.client';
import { SerperClient } from '../../core/search/serper.client';

const DAY_MS = 24 * 60 * 60_000;
const MAX_CACHED = 500;

/**
 * Google Images over the whole web, one Serper credit for each new search.
 * Nobody has checked the rights to these pictures, so they are for looking at, not for use.
 */
@Injectable()
export class WebImagesService {
  private readonly serper: SerperClient;
  private readonly cache = new Map<string, { at: number; items: WebImage[] }>();

  constructor(@Inject(ENV) env: Env) {
    this.serper = new SerperClient(env.SERPER_API_KEY, (...args) =>
      this.fetchImpl(...args),
    );
  }

  /** Tests swap the fetcher. */
  fetchImpl: typeof fetch = (...args) => fetch(...args);

  async find(q: string): Promise<WebImage[]> {
    const key = q.normalize('NFC').toLowerCase();
    const saved = this.cache.get(key);
    if (saved && Date.now() - saved.at < DAY_MS) return saved.items;
    const items = (
      await this.serper.images(q).catch((error: unknown) => {
        throw new BadGatewayException(
          error instanceof SearchError
            ? error.message
            : 'Không tìm được ảnh trên Google',
        );
      })
    ).filter((i) => isPage(i.url) && isPage(i.pageUrl) && isPage(i.previewUrl));
    if (this.cache.size >= MAX_CACHED) this.cache.clear();
    this.cache.set(key, { at: Date.now(), items });
    return items;
  }
}

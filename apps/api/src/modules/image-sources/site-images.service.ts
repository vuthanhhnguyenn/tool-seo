import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { toPlainText } from '../../core/catalog/html';
import { allowedSiteHosts } from '../../core/catalog/sitemap-targets';
import { ENV, type Env } from '../../core/config/env';

export type SiteImage = {
  url: string;
  /** A smaller copy of the same picture, enough to look at. */
  previewUrl: string;
  name: string;
  alt: string;
  width: number | null;
  height: number | null;
  product: string | null;
  productUrl: string | null;
};

const text = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
const ProductSchema = z.object({
  name: text,
  permalink: text,
  images: z
    .array(z.object({ src: text, thumbnail: text, name: text, alt: text }))
    .default([]),
});
const MediaSchema = z.object({
  source_url: text,
  alt_text: text,
  mime_type: text,
  title: z.object({ rendered: text }).optional(),
  // WordPress sends an empty list when a file has no details.
  media_details: z
    .object({
      width: z.number().optional(),
      height: z.number().optional(),
      sizes: z
        .record(z.string(), z.object({ source_url: text }))
        .optional()
        .catch(undefined),
    })
    .optional()
    .catch(undefined),
});
const USABLE = /\.(?:jpe?g|png|webp)$/i;
const MAX_LISTED = 5_000;

/** Pictures the company website lists itself, through the same public endpoints the catalog sync reads. */
@Injectable()
export class SiteImagesService {
  /** Tests swap the fetcher. */
  fetchImpl: typeof fetch = fetch;
  private readonly hosts: string[];
  private readonly seen = new Set<string>();

  constructor(@Inject(ENV) private readonly env: Env) {
    this.hosts = allowedSiteHosts(env.SITE_URL);
  }

  async find(q: string, limit: number): Promise<SiteImage[]> {
    const answers = await Promise.allSettled([this.products(q), this.media(q)]);
    if (answers.every((a) => a.status === 'rejected'))
      throw new BadGatewayException(
        `Không đọc được ảnh từ website: ${(answers[0] as PromiseRejectedResult).reason}`,
      );
    const found = new Map<string, SiteImage>();
    // Product pictures come first: they say which product they show.
    for (const image of answers.flatMap((a) =>
      a.status === 'fulfilled' ? a.value : [],
    ))
      if (this.isSiteImage(image.url) && !found.has(image.url))
        found.set(image.url, image);
    const items = [...found.values()].slice(0, limit);
    if (this.seen.size > MAX_LISTED) this.seen.clear();
    for (const { url } of items) this.seen.add(url);
    return items;
  }

  /** True when the website itself listed this picture since the API started. */
  listed(url: string): boolean {
    return this.seen.has(url);
  }

  isSiteImage(value: string): boolean {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      !url.port &&
      !url.username &&
      this.hosts.includes(url.hostname) &&
      USABLE.test(url.pathname)
    );
  }

  private async products(q: string): Promise<SiteImage[]> {
    const rows = await this.read('/wp-json/wc/store/v1/products', {
      search: q,
      per_page: '10',
    });
    return z
      .array(ProductSchema)
      .parse(rows)
      .flatMap((p) =>
        p.images.map((image) => ({
          url: image.src,
          previewUrl: image.thumbnail || image.src,
          name: toPlainText(image.name),
          alt: toPlainText(image.alt),
          width: null,
          height: null,
          product: toPlainText(p.name),
          productUrl: p.permalink || null,
        })),
      );
  }

  private async media(q: string): Promise<SiteImage[]> {
    const rows = await this.read('/wp-json/wp/v2/media', {
      search: q,
      media_type: 'image',
      per_page: '30',
      _fields: 'source_url,alt_text,mime_type,title,media_details',
    });
    return z
      .array(MediaSchema)
      .parse(rows)
      .map((m) => {
        const sizes = m.media_details?.sizes;
        return {
          url: m.source_url,
          previewUrl:
            sizes?.medium_large?.source_url ||
            sizes?.medium?.source_url ||
            m.source_url,
          name: toPlainText(m.title?.rendered ?? ''),
          alt: toPlainText(m.alt_text),
          width: m.media_details?.width ?? null,
          height: m.media_details?.height ?? null,
          product: null,
          productUrl: null,
        };
      });
  }

  private async read(path: string, query: Record<string, string>) {
    const url = new URL(path, this.env.SITE_URL);
    for (const [name, value] of Object.entries(query))
      url.searchParams.set(name, value);
    const res = await this.fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as unknown;
  }
}

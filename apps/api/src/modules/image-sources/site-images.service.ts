import { BadGatewayException, Inject, Injectable } from '@nestjs/common';
import type { SiteImage, WebImage } from '@seo/shared';
import { z } from 'zod';
import { toPlainText } from '../../core/catalog/html';
import { allowedSiteHosts } from '../../core/catalog/sitemap-targets';
import { ENV, type Env } from '../../core/config/env';
import { SiteImageIndex, wordsOf } from './site-image-index';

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
const PostSchema = z.object({
  link: text,
  content: z.object({ rendered: text }),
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

  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly index: SiteImageIndex,
  ) {
    this.hosts = allowedSiteHosts(env.SITE_URL);
  }

  async find(q: string, limit: number): Promise<SiteImage[]> {
    const kept = await this.index.search(q, limit);
    if (kept) return kept;
    const answers = await Promise.allSettled([
      this.products(q),
      this.articles(q),
    ]);
    if (answers.every((a) => a.status === 'rejected'))
      throw new BadGatewayException(
        ((answers[0] as PromiseRejectedResult).reason as Error).message,
      );
    const found = new Map<string, SiteImage>();
    for (const image of answers.flatMap((a) =>
      a.status === 'fulfilled' ? a.value : [],
    ))
      if (this.isSiteImage(image.url) && !found.has(image.url))
        found.set(image.url, image);
    // A page matches as a whole, so its pictures are ranked by their own words.
    const words = wordsOf(q);
    const score = (image: SiteImage) => {
      const own = new Set(
        wordsOf(`${image.alt} ${image.name} ${image.product ?? ''}`),
      );
      return words.filter((word) => own.has(word)).length;
    };
    const items = [...found.values()]
      .map((image) => ({ image, points: score(image) }))
      .sort((a, b) => b.points - a.points)
      .slice(0, limit)
      .map(({ image }) => image);
    this.remember(items);
    return items;
  }

  /** The same words, asked of Google for this website only. */
  within(q: string): string {
    return `site:${new URL(this.env.SITE_URL).hostname} ${q}`;
  }

  /** Only files kept on the website; they count as listed by it. */
  keepSite(images: WebImage[]): WebImage[] {
    const own = images.filter((i) => this.isSiteImage(i.url));
    this.remember(own);
    return own;
  }

  private remember(images: { url: string }[]) {
    if (this.seen.size > MAX_LISTED) this.seen.clear();
    for (const { url } of images) this.seen.add(url);
  }

  /** True when the website itself listed this picture. */
  async listed(url: string): Promise<boolean> {
    return this.seen.has(url) || (await this.index.has(url));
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
          pageUrl: p.permalink || null,
        })),
      );
  }

  /** Articles carry the most pictures, each with an alt that says what it shows. */
  private async articles(q: string): Promise<SiteImage[]> {
    const rows = await this.read('/wp-json/wp/v2/posts', {
      search: q,
      per_page: '10',
      _fields: 'link,content',
    });
    return z
      .array(PostSchema)
      .parse(rows)
      .flatMap((post) =>
        [...post.content.rendered.matchAll(/<img\b[^>]*>/gi)].map(([tag]) => {
          const attr = (name: string) =>
            toPlainText(
              new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1] ?? '',
            );
          const url = attr('src');
          return {
            url,
            previewUrl: url,
            name: '',
            alt: attr('alt'),
            width: Number(attr('width')) || null,
            height: Number(attr('height')) || null,
            product: null,
            pageUrl: post.link || null,
          };
        }),
      );
  }

  private async read(path: string, query: Record<string, string>) {
    const url = new URL(path, this.env.SITE_URL);
    for (const [name, value] of Object.entries(query))
      url.searchParams.set(name, value);
    const res = await this.fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(30_000),
    });
    if (res.status === 403)
      throw new Error(
        'Website Hupuna đang chặn máy chủ của tool (HTTP 403), cần nhờ bên hosting mở',
      );
    if (!res.ok) throw new Error(`Website Hupuna trả lỗi HTTP ${res.status}`);
    return (await res.json()) as unknown;
  }
}

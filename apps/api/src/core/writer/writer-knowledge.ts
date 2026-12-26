import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../config/env';

const TIMEOUT_MS = 20_000;
const MAX_CHARS = 12_000;
const Documents = z.object({
  items: z.array(
    z.object({
      slug: z.string(),
      keywords: z.array(z.string()),
      body: z.string(),
    }),
  ),
});

const Topic = z.object({
  sense: z.string(),
  productUrls: z.array(z.string()),
  /** What Hupuna sells under this name: sizes, specs and prices, or that it sells none. Empty when the catalog could not be read. */
  profile: z.string().default(''),
  /** False: no product of the catalog has this name. Null when the catalog could not be read. */
  listed: z.boolean().nullable().default(null),
  /** The prices an article may quote. */
  prices: z.string().default(''),
  /** What a person at Hupuna confirmed about the product: stands above every other source. */
  confirmed: z.string().default(''),
  /** The parts this kind of article must have, and what must be right about this kind of product. */
  frame: z.string().default(''),
  sheet: z.string().default(''),
});
export type Topic = z.infer<typeof Topic>;
export type ArticleKind = { pageType?: 'blog' | 'product'; frame?: string };

/** Lowercase, no accents, words between single spaces. */
const plain = (text: string) =>
  ` ${text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()} `;

/** The product documents of the team, picked by keyword the same way the Writer does. */
@Injectable()
export class WriterKnowledge {
  private readonly log = new Logger(WriterKnowledge.name);

  constructor(@Inject(ENV) private readonly env: Env) {}

  async about(terms: string[]): Promise<string> {
    const wanted = terms.map(plain);
    return (await this.documents())
      .filter((doc) =>
        doc.keywords.some((k) =>
          wanted.some((term) => term.includes(plain(k))),
        ),
      )
      .map((doc) => doc.body)
      .join('\n\n')
      .slice(0, MAX_CHARS);
  }

  /** What the keyword really names, decided by the Writer; null when it cannot say, so the article goes on without it. */
  async topic(
    keyword: string,
    secondary: string[],
    kind: ArticleKind = {},
  ): Promise<Topic | null> {
    // A sleeping Writer often misses the first call, and an article without product data gets facts wrong.
    return (
      (await this.loadTopic(keyword, secondary, kind)) ??
      (await this.loadTopic(keyword, secondary, kind))
    );
  }

  /** What the research steps must know about a product they would otherwise judge by its name alone. Empty when there is nothing to add. */
  async note(keyword: string): Promise<string> {
    const topic = keyword.trim() ? await this.topic(keyword, []) : null;
    if (!topic) return '';
    return [
      topic.confirmed &&
        `Người của Hupuna đã xác nhận, đứng trên mọi nguồn khác:\n${topic.confirmed}`,
      topic.listed === false &&
        `Danh mục Hupuna chưa có sản phẩm nào tên như "${keyword}": đây là sản phẩm mới đang được tìm hiểu.`,
    ]
      .filter(Boolean)
      .join('\n\n');
  }

  /** True only when the catalog was read and holds none of these products. */
  async allNew(keywords: string[]): Promise<boolean> {
    const topics = await Promise.all(keywords.map((k) => this.topic(k, [])));
    return topics.length > 0 && topics.every((t) => t?.listed === false);
  }

  private async loadTopic(
    keyword: string,
    secondary: string[],
    kind: ArticleKind,
  ): Promise<Topic | null> {
    try {
      const response = await fetch(
        `${this.env.WRITER_URL.replace(/\/$/, '')}/writing/knowledge/topic`,
        {
          method: 'POST',
          headers: {
            'x-internal-key': this.env.API_KEY,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ keyword, secondary, ...kind }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new Error(`Writer answered ${response.status}`);
      return Topic.parse(await response.json());
    } catch (error) {
      this.log.warn(`Topic not loaded: ${String(error).slice(0, 200)}`);
      return null;
    }
  }

  /** An article can be written without them, so a sleeping Writer does not stop it. */
  private async documents() {
    try {
      const response = await fetch(
        `${this.env.WRITER_URL.replace(/\/$/, '')}/writing/knowledge`,
        {
          headers: { 'x-internal-key': this.env.API_KEY },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      return Documents.parse(await response.json()).items;
    } catch (error) {
      this.log.warn(`Knowledge not loaded: ${String(error).slice(0, 200)}`);
      return [];
    }
  }
}

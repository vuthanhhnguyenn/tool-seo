import { Inject, Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { ENV, type Env } from '../../core/config/env';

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
  /** The prices an article may quote. */
  prices: z.string().default(''),
  /** What a person at Hupuna confirmed about the product: stands above every other source. */
  confirmed: z.string().default(''),
});
export type Topic = z.infer<typeof Topic>;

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
  async topic(keyword: string, secondary: string[]): Promise<Topic | null> {
    // A sleeping Writer often misses the first call, and an article without product data gets facts wrong.
    return (
      (await this.loadTopic(keyword, secondary)) ??
      (await this.loadTopic(keyword, secondary))
    );
  }

  private async loadTopic(
    keyword: string,
    secondary: string[],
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
          body: JSON.stringify({ keyword, secondary }),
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

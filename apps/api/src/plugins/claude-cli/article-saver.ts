import { HttpException, Inject, Injectable } from '@nestjs/common';
import {
  EXTERNAL_LINKS,
  type DraftLink,
  type WrittenArticle,
} from '@seo/shared';
import { z } from 'zod';
import { CatalogService } from '../../core/catalog/catalog.service';
import { ENV, type Env } from '../../core/config/env';
import type { ThreadDoc } from './thread.store';

const TIMEOUT_MS = 60_000;
const FACTS_CHARS = 2000;
const MAX_IMAGES = 4;
const OUTSIDE = new Set(EXTERNAL_LINKS.map((l) => l.url));
const Created = z.object({ id: z.number().int().positive() });
const Failed = z.object({ code: z.string(), message: z.string() });

/** Puts an article Claude wrote into "Bài viết" as a draft, where it is edited and approved like the others. */
@Injectable()
export class ArticleSaver {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly catalog: CatalogService,
  ) {}

  async exists(articleId: number): Promise<boolean> {
    return (await this.call(`/${articleId}`)).status !== 404;
  }

  async save(
    article: WrittenArticle,
    request: NonNullable<ThreadDoc['article']>,
    user: string,
  ): Promise<number> {
    const response = await this.call(
      '/import',
      {
        focusKeyword: request.keyword,
        secondaryKeywords: (request.secondary ?? []).slice(0, 30),
        groupId: request.groupId ?? this.allProducts(),
        intent: request.intent ?? 'informational',
        pageType: request.pageType ?? 'blog',
        facts: (request.briefFacts ?? '').slice(0, FACTS_CHARS),
        questions: request.questions ?? [],
        notes: request.notes ?? '',
        ...(request.intents?.length && { intents: request.intents }),
        ...(request.style && { style: request.style }),
        competitorRunId: request.competitorRunId ?? null,
        titles: article.titles,
        images: this.images(article),
        draft: {
          draft: {
            title: article.title,
            h1: article.h1,
            meta: article.meta,
            slug: article.slug,
            focusKeyword: request.keyword,
            intro: article.intro,
            sections: article.sections,
          },
          faq: article.faq,
          incomplete: [],
          links: this.known(article.links, request),
        },
      },
      user,
    );
    const body: unknown = await response.json().catch(() => null);
    const created = Created.safeParse(body);
    if (response.ok && created.success) return created.data.id;
    const failed = Failed.safeParse(body);
    throw new HttpException(
      failed.success
        ? failed.data
        : { code: 'SAVE_FAILED', message: 'Dịch vụ viết bài không lưu được' },
      response.ok ? 502 : response.status,
    );
  }

  /** Claude is told to pick from the list, but only pages the catalog knows and approved outside pages may become links. */
  private known(
    links: DraftLink[],
    request: { keyword: string; secondary?: string[] },
  ): DraftLink[] {
    const path = (url: string) => url.replace(/\/+$/, '');
    const urls = new Set(
      this.catalog
        .linkTargets([request.keyword, ...(request.secondary ?? [])])
        .map((t) => path(t.url)),
    );
    return links.filter((l) =>
      l.kind === 'internal' ? urls.has(path(l.url)) : OUTSIDE.has(l.url),
    );
  }

  /** Ideas for the picture step of the article: one under the opening, the others in their sections. */
  private images(article: WrittenArticle) {
    return article.images
      .filter((image) => image.alt)
      .slice(0, MAX_IMAGES)
      .map((image, i) => {
        const cover = image.sectionIndex === -1 && i === 0;
        return {
          shot: image.shot,
          alt: image.alt,
          sectionIndex: cover ? -1 : Math.max(0, image.sectionIndex),
          ...(!cover && { placement: 'bottom' }),
        };
      });
  }

  private allProducts(): number {
    const groups = this.catalog.groups();
    const all = groups.find((g) => /^tất cả sản phẩm$/i.test(g.name.trim()));
    const group = all ?? groups[0];
    if (!group)
      throw new HttpException(
        {
          code: 'NO_GROUP',
          message:
            'Chưa có nhóm sản phẩm nào. Đồng bộ website ở trang Website & Dữ liệu trước.',
        },
        409,
      );
    return group.id;
  }

  private async call(
    path: string,
    body?: unknown,
    user = 'tro-ly-rieng',
  ): Promise<Response> {
    try {
      return await fetch(
        `${this.env.WRITER_URL.replace(/\/$/, '')}/writing/articles${path}`,
        {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            'x-internal-key': this.env.API_KEY,
            'x-user-email': user,
            ...(body !== undefined && { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
    } catch {
      throw new HttpException(
        {
          code: 'WRITER_DOWN',
          message: 'Dịch vụ viết bài chưa chạy, thử lại sau một phút',
        },
        502,
      );
    }
  }
}

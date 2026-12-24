import { BadGatewayException, Injectable } from '@nestjs/common';
import { z } from 'zod';

export const OPENVERSE = 'https://api.openverse.org/v1/images/';
/** Licenses that allow use on a company website. The Writer checks them again before saving. */
export const FREE_LICENSES = ['cc0', 'pdm', 'by', 'by-sa'] as const;

const text = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
const FoundSchema = z.object({
  results: z.array(
    z.object({
      id: z.uuid(),
      title: text,
      creator: text,
      license: text,
      license_version: text,
      foreign_landing_url: text,
      width: z.number().nullish(),
      height: z.number().nullish(),
      tags: z.array(z.object({ name: text })).nullish(),
    }),
  ),
});

/** Openly licensed pictures from Openverse, which gathers Wikimedia Commons, Flickr and museums. */
@Injectable()
export class FreeImagesService {
  /** Tests swap the fetcher. */
  fetchImpl: typeof fetch = fetch;

  async find(q: string, limit: number) {
    const url = new URL(OPENVERSE);
    url.searchParams.set('q', q);
    url.searchParams.set('license', FREE_LICENSES.join(','));
    url.searchParams.set('page_size', String(limit));
    const res = await this.fetchImpl(url.toString(), {
      signal: AbortSignal.timeout(30_000),
    }).catch(() => {
      throw new BadGatewayException('Kho ảnh Openverse không trả lời');
    });
    if (res.status === 429)
      throw new BadGatewayException(
        'Kho ảnh Openverse đang giới hạn lượt tìm, thử lại sau một phút',
      );
    if (!res.ok)
      throw new BadGatewayException(
        `Kho ảnh Openverse trả lỗi HTTP ${res.status}`,
      );
    const { results } = FoundSchema.parse(await res.json());
    return results
      .filter((r) => FREE_LICENSES.some((license) => license === r.license))
      .map((r) => ({
        id: r.id,
        title: r.title,
        creator: r.creator,
        license: `${r.license} ${r.license_version}`.trim(),
        sourceUrl: r.foreign_landing_url,
        previewUrl: `${OPENVERSE}${r.id}/thumb/`,
        width: r.width ?? null,
        height: r.height ?? null,
        tags: (r.tags ?? []).slice(0, 8).map((t) => t.name),
      }));
  }
}

export const isFreePreview = (url: string) =>
  url.startsWith(OPENVERSE) &&
  /^[0-9a-f-]{36}\/thumb\/$/.test(url.slice(OPENVERSE.length));

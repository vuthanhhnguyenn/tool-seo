import { z } from 'zod';
import type { FreeImage, ImageCredit } from '@seo/shared';
import type { Env } from '../../core/config/env';

/** Answers with JSON or throws an error that says why the library gave none. */
export type ReadJson = (
  url: URL,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<unknown>;
export type FreeProvider = {
  id: 'pexels' | 'pixabay' | 'commons' | 'openverse';
  name: string;
  search: (q: string, limit: number, read: ReadJson) => Promise<FreeImage[]>;
  /** Who to credit and where the file is, asked again so a licence cannot be made up. */
  item: (
    id: string,
    read: ReadJson,
  ) => Promise<{ credit: ImageCredit; fileUrl: string } | null>;
};

const text = z
  .string()
  .nullish()
  .transform((v) => v ?? '');
const size = z.number().nullish().default(null);

export function freeProviders(env: Env): FreeProvider[] {
  return [
    ...(env.PEXELS_API_KEY ? [pexels(env.PEXELS_API_KEY)] : []),
    ...(env.PIXABAY_API_KEY ? [pixabay(env.PIXABAY_API_KEY)] : []),
    commons,
    openverse(env.OPENVERSE_CLIENT_ID, env.OPENVERSE_CLIENT_SECRET),
  ];
}

const PexelsPhoto = z.object({
  id: z.number(),
  width: size,
  height: size,
  url: z.url(),
  photographer: text,
  alt: text,
  src: z.object({ medium: z.url(), large2x: z.url() }),
});

function pexels(key: string): FreeProvider {
  const base = 'https://api.pexels.com/v1/';
  const init = { headers: { authorization: key } };
  return {
    id: 'pexels',
    name: 'Pexels',
    async search(q, limit, read) {
      const url = new URL('search', base);
      url.searchParams.set('query', q);
      url.searchParams.set('per_page', String(limit));
      const { photos } = z
        .object({ photos: z.array(PexelsPhoto) })
        .parse(await read(url, init));
      return photos.map((p) => ({
        id: `pexels:${p.id}`,
        source: 'Pexels',
        title: p.alt,
        creator: p.photographer,
        license: 'Pexels',
        sourceUrl: p.url,
        previewUrl: p.src.medium,
        width: p.width,
        height: p.height,
        tags: [],
      }));
    },
    async item(id, read) {
      const p = PexelsPhoto.parse(
        await read(new URL(`photos/${id}`, base), init),
      );
      return {
        credit: {
          id: `pexels:${p.id}`,
          title: p.alt,
          creator: p.photographer,
          license: 'Pexels',
          licenseUrl: 'https://www.pexels.com/license/',
          sourceUrl: p.url,
        },
        fileUrl: p.src.large2x,
      };
    },
  };
}

const PixabayHit = z.object({
  id: z.number(),
  pageURL: z.url(),
  tags: text,
  webformatURL: z.url(),
  largeImageURL: z.url(),
  user: text,
});

function pixabay(key: string): FreeProvider {
  const find = async (params: Record<string, string>, read: ReadJson) => {
    const url = new URL('https://pixabay.com/api/');
    for (const [name, value] of Object.entries({ key, ...params }))
      url.searchParams.set(name, value);
    return z.object({ hits: z.array(PixabayHit) }).parse(await read(url)).hits;
  };
  return {
    id: 'pixabay',
    name: 'Pixabay',
    async search(q, limit, read) {
      const hits = await find(
        {
          q: q.slice(0, 100),
          image_type: 'photo',
          safesearch: 'true',
          per_page: String(Math.max(3, limit)),
        },
        read,
      );
      return hits.slice(0, limit).map((h) => ({
        id: `pixabay:${h.id}`,
        source: 'Pixabay',
        title: h.tags,
        creator: h.user,
        license: 'Pixabay',
        sourceUrl: h.pageURL,
        previewUrl: h.webformatURL,
        width: null,
        height: null,
        tags: [],
      }));
    },
    async item(id, read) {
      const [h] = await find({ id }, read);
      if (!h) return null;
      return {
        credit: {
          id: `pixabay:${h.id}`,
          title: h.tags,
          creator: h.user,
          license: 'Pixabay',
          licenseUrl: 'https://pixabay.com/service/license-summary/',
          sourceUrl: h.pageURL,
        },
        fileUrl: h.largeImageURL,
      };
    },
  };
}

const meta = z.object({ value: z.coerce.string() }).optional();
const CommonsPage = z.object({
  pageid: z.number(),
  index: z.number().default(0),
  title: z.string(),
  imageinfo: z
    .array(
      z.object({
        thumburl: z.url(),
        descriptionurl: z.url(),
        width: size,
        height: size,
        extmetadata: z.object({
          License: meta,
          LicenseShortName: meta,
          LicenseUrl: meta,
          Artist: meta,
        }),
      }),
    )
    .min(1),
});
/** Commons also holds files under older or unusual terms: only the ones read here are used. */
const COMMONS_LICENSE = /^(?:cc0|pd|cc-by(?:-sa)?-\d)/i;
const withoutTags = (html = '') =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const askCommons = async (
  params: Record<string, string>,
  width: string,
  read: ReadJson,
) => {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  for (const [name, value] of Object.entries({
    action: 'query',
    format: 'json',
    formatversion: '2',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiextmetadatafilter: 'License|LicenseShortName|LicenseUrl|Artist',
    iiurlwidth: width,
    ...params,
  }))
    url.searchParams.set(name, value);
  const answer = z
    .object({
      query: z.object({ pages: z.array(z.unknown()) }).optional(),
    })
    .parse(await read(url));
  return (answer.query?.pages ?? [])
    .flatMap((page) => CommonsPage.safeParse(page).data ?? [])
    .filter((p) =>
      COMMONS_LICENSE.test(p.imageinfo[0].extmetadata.License?.value ?? ''),
    )
    .sort((a, b) => a.index - b.index);
};

const commons: FreeProvider = {
  id: 'commons',
  name: 'Wikimedia Commons',
  async search(q, limit, read) {
    const pages = await askCommons(
      {
        generator: 'search',
        gsrnamespace: '6',
        gsrsearch: `${q} filetype:bitmap`,
        gsrlimit: String(limit),
      },
      '500',
      read,
    );
    return pages.map(({ pageid, title, imageinfo: [info] }) => ({
      id: `commons:${pageid}`,
      source: 'Wikimedia Commons',
      title: title.replace(/^File:|\.\w+$/g, ''),
      creator: withoutTags(info.extmetadata.Artist?.value),
      license: info.extmetadata.LicenseShortName?.value ?? '',
      sourceUrl: info.descriptionurl,
      previewUrl: info.thumburl,
      width: info.width,
      height: info.height,
      tags: [],
    }));
  },
  async item(id, read) {
    const [page] = await askCommons({ pageids: id }, '1280', read);
    if (!page) return null;
    const [info] = page.imageinfo;
    return {
      credit: {
        id: `commons:${page.pageid}`,
        title: page.title.replace(/^File:|\.\w+$/g, ''),
        creator: withoutTags(info.extmetadata.Artist?.value),
        license:
          info.extmetadata.LicenseShortName?.value ?? 'Phạm vi công cộng',
        licenseUrl: info.extmetadata.LicenseUrl?.value ?? '',
        sourceUrl: info.descriptionurl,
      },
      fileUrl: info.thumburl,
    };
  },
};

const OPENVERSE = 'https://api.openverse.org/v1/';
const OPENVERSE_LICENSES: Record<string, string> = {
  cc0: 'CC0',
  pdm: 'Phạm vi công cộng',
  by: 'CC BY',
  'by-sa': 'CC BY-SA',
};
const OpenverseImage = z.object({
  id: z.uuid(),
  title: text,
  creator: text,
  license: text,
  license_version: text,
  license_url: text,
  foreign_landing_url: z.url(),
  width: size,
  height: size,
  tags: z.array(z.object({ name: text })).nullish(),
});
const openverseLicense = (r: z.infer<typeof OpenverseImage>) =>
  r.license === 'pdm'
    ? OPENVERSE_LICENSES.pdm
    : `${OPENVERSE_LICENSES[r.license]} ${r.license_version}`.trim();

/** Gathers Flickr, museums and more. A free account only raises the number of searches. */
function openverse(clientId: string, clientSecret: string): FreeProvider {
  let token = { value: '', until: 0 };
  const init = async (read: ReadJson) => {
    if (!clientId || !clientSecret) return undefined;
    if (token.until < Date.now()) {
      const answer = z
        .object({ access_token: z.string(), expires_in: z.number() })
        .parse(
          await read(new URL('auth_tokens/token/', OPENVERSE), {
            method: 'POST',
            headers: { 'content-type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              grant_type: 'client_credentials',
              client_id: clientId,
              client_secret: clientSecret,
            }).toString(),
          }),
        );
      token = {
        value: answer.access_token,
        until: Date.now() + (answer.expires_in - 60) * 1000,
      };
    }
    return { headers: { authorization: `Bearer ${token.value}` } };
  };
  return {
    id: 'openverse',
    name: 'Openverse',
    async search(q, limit, read) {
      const url = new URL('images/', OPENVERSE);
      url.searchParams.set('q', q);
      url.searchParams.set('license', Object.keys(OPENVERSE_LICENSES).join());
      url.searchParams.set('page_size', String(limit));
      const { results } = z
        .object({ results: z.array(OpenverseImage) })
        .parse(await read(url, await init(read)));
      return results
        .filter((r) => r.license in OPENVERSE_LICENSES)
        .map((r) => ({
          id: `openverse:${r.id}`,
          source: 'Openverse',
          title: r.title,
          creator: r.creator,
          license: openverseLicense(r),
          sourceUrl: r.foreign_landing_url,
          previewUrl: `${OPENVERSE}images/${r.id}/thumb/`,
          width: r.width,
          height: r.height,
          tags: (r.tags ?? []).slice(0, 8).map((t) => t.name),
        }));
    },
    async item(id, read) {
      const r = OpenverseImage.parse(
        await read(new URL(`images/${id}/`, OPENVERSE), await init(read)),
      );
      if (!(r.license in OPENVERSE_LICENSES)) return null;
      return {
        credit: {
          id: `openverse:${r.id}`,
          title: r.title,
          creator: r.creator,
          license: openverseLicense(r),
          licenseUrl: r.license_url,
          sourceUrl: r.foreign_landing_url,
        },
        fileUrl: `${OPENVERSE}images/${r.id}/thumb/?full_size=true`,
      };
    },
  };
}

/** Where the libraries keep the files their answers point to. */
const FILE_HOSTS = [
  'images.pexels.com',
  'pixabay.com',
  'cdn.pixabay.com',
  'upload.wikimedia.org',
];
export const isLibraryFile = (value: string) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.port || url.username) return false;
  return (
    FILE_HOSTS.includes(url.hostname) ||
    (url.hostname === 'api.openverse.org' &&
      /^\/v1\/images\/[0-9a-f-]{36}\/thumb\/$/.test(url.pathname))
  );
};

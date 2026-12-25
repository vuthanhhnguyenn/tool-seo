import type { Env } from '../../core/config/env';
import { testMongo } from '../../core/db/testing';
import { FreeImagesService } from './free-images.service';
import { ImageSourcesController } from './image-sources.controller';
import { SiteImageIndex } from './site-image-index';
import { SiteImagesService } from './site-images.service';
import { WebImagesService } from './web-images.service';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const SITE = 'https://hupuna.com/wp-content/uploads';
const ID = '3f2b8d1e-7c4a-4b6d-9e21-5a0c8f7b6d43';

function setup(keys: Partial<Env> = {}) {
  const env = { SITE_URL: 'https://hupuna.com', ...keys } as Env;
  // Nothing kept yet, so the website itself is asked.
  const index = {
    search: () => Promise.resolve(null),
    has: () => Promise.resolve(false),
  } as unknown as SiteImageIndex;
  const site = new SiteImagesService(env, index);
  const free = new FreeImagesService(env);
  const web = new WebImagesService(env);
  return {
    site,
    free,
    web,
    controller: new ImageSourcesController(site, free, index, web),
  };
}

describe('pictures on the website', () => {
  it('ranks pictures by their own words, lists each once and remembers them', async () => {
    const { site, controller } = setup();
    site.fetchImpl = (url) =>
      Promise.resolve(
        String(url).includes('/wc/store/')
          ? json([
              {
                name: 'Hộp trà &amp; quà',
                permalink: 'https://hupuna.com/hop-tra/',
                images: [
                  { src: `${SITE}/a.jpg`, thumbnail: `${SITE}/a-300.jpg` },
                ],
              },
            ])
          : json([
              {
                link: 'https://hupuna.com/bai/',
                content: {
                  rendered: `<img src="${SITE}/other.jpg" alt="Kho hàng"><img class="x" src="${SITE}/b.webp" alt="Hộp trà nắp nam châm" width="900"><img src="${SITE}/a.jpg"><img src="https://elsewhere.com/c.jpg" alt="hộp trà"><img src="${SITE}/d.svg">`,
                },
              },
            ]),
      );
    const { items } = await controller.findSite({ q: 'hộp trà' });
    expect(items.map((i) => [i.url, i.previewUrl, i.product])).toEqual([
      [`${SITE}/a.jpg`, `${SITE}/a-300.jpg`, 'Hộp trà & quà'],
      [`${SITE}/b.webp`, `${SITE}/b.webp`, null],
      [`${SITE}/other.jpg`, `${SITE}/other.jpg`, null],
    ]);
    expect(await controller.listed(`${SITE}/b.webp`)).toEqual({ listed: true });
    expect(await controller.listed(`${SITE}/z.jpg`)).toEqual({ listed: false });
  });

  it('works with one source down and says so when both are', async () => {
    const { site } = setup();
    site.fetchImpl = (url) =>
      Promise.resolve(
        String(url).includes('/wc/store/')
          ? json({}, 403)
          : json([
              { link: '', content: { rendered: `<img src="${SITE}/b.jpg">` } },
            ]),
      );
    expect(await site.find('hộp', 5)).toHaveLength(1);
    site.fetchImpl = () => Promise.resolve(json({}, 403));
    await expect(site.find('hộp', 5)).rejects.toThrow('403');
  });
});

const openverse = {
  id: ID,
  title: 'Box',
  creator: 'An',
  license_version: '4.0',
  foreign_landing_url: 'https://x.org/1',
};
const commons = (pageid: number, index: number, license: string) => ({
  pageid,
  index,
  title: `File:Box ${pageid}.jpg`,
  imageinfo: [
    {
      thumburl: `https://upload.wikimedia.org/${pageid}.jpg`,
      descriptionurl: `https://commons.wikimedia.org/${pageid}`,
      extmetadata: {
        License: { value: license },
        LicenseShortName: { value: license.toUpperCase() },
        Artist: { value: '<a href="#">Lan</a>' },
      },
    },
  ],
});
const pexels = {
  id: 9,
  url: 'https://www.pexels.com/photo/9/',
  photographer: 'Minh',
  alt: 'Wooden box',
  src: {
    medium: 'https://images.pexels.com/9-m.jpg',
    large2x: 'https://images.pexels.com/9-l.jpg',
  },
};

describe('pictures from free libraries', () => {
  it('mixes the libraries, drops other licences and asks again only after a day', async () => {
    const { free } = setup({ PEXELS_API_KEY: 'key' });
    const asked: string[] = [];
    free.fetchImpl = (input) => {
      const { hostname } = new URL(String(input));
      asked.push(hostname);
      if (hostname === 'api.pexels.com')
        return Promise.resolve(json({ photos: [pexels] }));
      if (hostname === 'commons.wikimedia.org')
        return Promise.resolve(
          json({
            query: {
              pages: [
                commons(2, 2, 'cc-by-4.0'),
                commons(1, 1, 'cc0'),
                commons(3, 3, 'gfdl'),
              ],
            },
          }),
        );
      return Promise.resolve(
        json({
          results: [
            { ...openverse, license: 'by' },
            { ...openverse, license: 'by-nc' },
          ],
        }),
      );
    };
    const { items, unavailable } = await free.find('wine box', 10);
    expect(items.map((i) => [i.id, i.creator, i.license])).toEqual([
      ['pexels:9', 'Minh', 'Pexels'],
      ['commons:1', 'Lan', 'CC0'],
      [`openverse:${ID}`, 'An', 'CC BY 4.0'],
      ['commons:2', 'Lan', 'CC-BY-4.0'],
    ]);
    expect(unavailable).toEqual([]);
    await free.find('Wine box', 10);
    expect(asked).toHaveLength(3);
  });

  it('keeps going when one library is out of searches, and says which', async () => {
    const { free } = setup();
    free.fetchImpl = (input) =>
      Promise.resolve(
        String(input).includes('openverse')
          ? json({}, 429)
          : json({ query: { pages: [commons(1, 1, 'cc0')] } }),
      );
    const { items, unavailable } = await free.find('box', 10);
    expect(items).toHaveLength(1);
    expect(unavailable).toEqual([
      { source: 'Openverse', reason: 'đã hết lượt tìm, thử lại sau' },
    ]);
  });

  it('waits when a library asks to slow down, but not for a long quota', async () => {
    const { free } = setup();
    const calls = { commons: 0, openverse: 0 };
    const slow = (seconds: string) =>
      new Response('', { status: 429, headers: { 'retry-after': seconds } });
    free.fetchImpl = (input) => {
      if (String(input).includes('openverse')) {
        calls.openverse++;
        return Promise.resolve(slow('3600'));
      }
      return Promise.resolve(
        calls.commons++ === 0
          ? slow('0.01')
          : json({ query: { pages: [commons(1, 1, 'cc0')] } }),
      );
    };
    const { items, unavailable } = await free.find('box', 10);
    expect(items.map((i) => i.id)).toEqual(['commons:1']);
    expect(unavailable.map((u) => u.source)).toEqual(['Openverse']);
    expect(calls).toEqual({ commons: 2, openverse: 1 });
  });

  it('hands over a file only with a licence checked again', async () => {
    const { free } = setup();
    const answer = (license: string) => {
      free.fetchImpl = (input) =>
        Promise.resolve(
          String(input).includes('/thumb/')
            ? new Response('x')
            : json({ ...openverse, license }),
        );
    };
    answer('by');
    expect(await free.item(`openverse:${ID}`)).toMatchObject({
      credit: { license: 'CC BY 4.0', sourceUrl: 'https://x.org/1' },
      data: 'eA==',
    });
    answer('by-nc');
    await expect(free.item(`openverse:${ID}`)).rejects.toThrow('Giấy phép');
    for (const id of ['pexels:9', 'openverse:../x', 'other:1', ''])
      await expect(free.item(id)).rejects.toThrow('Mã ảnh không hợp lệ');
  });
});

describe('looking at pictures', () => {
  it('opens only addresses the two searches give', async () => {
    const { controller } = setup();
    const opened: string[] = [];
    controller.fetchImpl = (url) => {
      opened.push(String(url));
      return Promise.resolve(
        String(url).endsWith('/thumb/')
          ? new Response('x', { headers: { 'content-type': 'image/jpeg' } })
          : json({}, 403),
      );
    };
    const thumb = `https://api.openverse.org/v1/images/${ID}/thumb/`;
    const { images } = await controller.look({
      urls: [thumb, `${SITE}/a.jpg`],
    });
    expect(images).toEqual([
      { url: thumb, mimeType: 'image/jpeg', data: 'eA==' },
      { url: `${SITE}/a.jpg`, error: 'HTTP 403' },
    ]);
    for (const url of [
      'http://127.0.0.1/a.jpg',
      'https://hupuna.com.evil.com/a.jpg',
      'https://hupuna.com/wp-admin/',
      'https://api.openverse.org/v1/images/../../x/thumb/',
    ])
      await expect(controller.look({ urls: [url] })).rejects.toThrow(
        'Chỉ xem được',
      );
    expect(opened).toHaveLength(2);
  });
});

describe('the kept picture list of the website', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;
  beforeAll(async () => {
    mongo = await testMongo();
  });
  afterAll(() => mongo.close());

  it('answers without asking the website, and a whole new reading drops what is gone', async () => {
    const env = { SITE_URL: 'https://hupuna.com' } as Env;
    const index = new SiteImageIndex(mongo.db, env);
    const site = new SiteImagesService(env, index);
    site.fetchImpl = () => Promise.reject(new Error('không được gọi'));
    const controller = new ImageSourcesController(
      site,
      new FreeImagesService(env),
      index,
      new WebImagesService(env),
    );
    const picture = (name: string, label: string) => ({
      url: `${SITE}/${name}.jpg`,
      label,
    });
    await controller.saveSite({
      startedAt: '2026-12-01T00:00:00.000Z',
      last: false,
      images: [
        picture('a', 'Hộp carton nắp gài'),
        picture('b', 'Hộp cứng nắp nam châm &amp; ruy băng'),
        picture('c', 'Hộp trà'),
        picture('d', 'Hộp trà'),
        { url: 'https://evil.com/x.jpg', label: 'Hộp nam châm' },
      ],
    });
    const { items } = await controller.findSite({ q: 'hộp nam châm' });
    expect(items[0]).toMatchObject({
      url: `${SITE}/b.jpg`,
      alt: 'Hộp cứng nắp nam châm & ruy băng',
    });
    expect(items.map((i) => i.url)).not.toContain('https://evil.com/x.jpg');
    const tea = (await controller.findSite({ q: 'hộp trà' })).items;
    expect(tea.filter((i) => i.alt === 'Hộp trà')).toHaveLength(1);
    expect(await controller.listed(`${SITE}/a.jpg`)).toEqual({ listed: true });

    expect(
      await controller.saveSite({
        startedAt: '2026-12-02T00:00:00.000Z',
        last: true,
        images: [picture('c', 'Hộp trà')],
      }),
    ).toEqual({
      siteUrl: 'https://hupuna.com',
      count: 1,
      syncedAt: '2026-12-02T00:00:00.000Z',
    });
    expect((await controller.findSite({ q: 'nam châm' })).items).toEqual([]);
  });
});

describe('pictures anywhere on the web', () => {
  it('keeps website pictures apart from the others and pays once for a search', async () => {
    const { web, controller } = setup({ SERPER_API_KEY: 'key' });
    const asked: string[] = [];
    web.fetchImpl = (_url, init) => {
      asked.push((JSON.parse(String(init?.body)) as { q: string }).q);
      const image = (imageUrl: string) => ({
        title: 'Hộp',
        imageUrl,
        thumbnailUrl: 'https://g.com/t.jpg',
        domain: new URL(imageUrl).hostname,
        link: 'https://x.vn/hop',
      });
      return Promise.resolve(
        json({ images: [image(`${SITE}/g.jpg`), image('https://x.vn/a.jpg')] }),
      );
    };
    const urls = async (scope?: string) =>
      (await controller.findWeb({ q: 'hộp', scope })).items.map((i) => i.url);
    expect(await urls()).toEqual(['https://x.vn/a.jpg']);
    expect(await controller.listed(`${SITE}/g.jpg`)).toEqual({ listed: false });
    expect(await urls('site')).toEqual([`${SITE}/g.jpg`]);
    expect(await controller.listed(`${SITE}/g.jpg`)).toEqual({ listed: true });
    expect(await controller.listed('https://x.vn/a.jpg')).toEqual({
      listed: false,
    });
    await urls();
    expect(asked).toEqual(['hộp', 'site:hupuna.com hộp']);
  });

  it('says why when there is no key', async () => {
    const { controller } = setup({ SERPER_API_KEY: '' });
    await expect(controller.findWeb({ q: 'hộp' })).rejects.toThrow('SERPER');
  });
});

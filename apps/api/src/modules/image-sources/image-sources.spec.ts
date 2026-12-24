import type { Env } from '../../core/config/env';
import { FreeImagesService } from './free-images.service';
import { ImageSourcesController } from './image-sources.controller';
import { SiteImagesService } from './site-images.service';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status });
const SITE = 'https://hupuna.com/wp-content/uploads';
const ID = '3f2b8d1e-7c4a-4b6d-9e21-5a0c8f7b6d43';

function setup() {
  const site = new SiteImagesService({
    SITE_URL: 'https://hupuna.com',
  } as Env);
  const free = new FreeImagesService();
  return { site, free, controller: new ImageSourcesController(site, free) };
}

describe('pictures on the website', () => {
  it('lists product pictures first, once each, and remembers them', async () => {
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
              { source_url: `${SITE}/a.jpg`, media_details: [] },
              {
                source_url: `${SITE}/b.webp`,
                alt_text: 'Hộp nam châm',
                media_details: {
                  width: 900,
                  sizes: { medium: { source_url: `${SITE}/b-300.webp` } },
                },
              },
              { source_url: 'https://elsewhere.com/c.jpg' },
              { source_url: `${SITE}/d.svg` },
            ]),
      );
    const { items } = await controller.findSite({ q: 'hộp trà' });
    expect(items.map((i) => [i.url, i.previewUrl, i.product])).toEqual([
      [`${SITE}/a.jpg`, `${SITE}/a-300.jpg`, 'Hộp trà & quà'],
      [`${SITE}/b.webp`, `${SITE}/b-300.webp`, null],
    ]);
    expect(controller.listed(`${SITE}/b.webp`)).toEqual({ listed: true });
    expect(controller.listed(`${SITE}/z.jpg`)).toEqual({ listed: false });
  });

  it('works with one source down and says so when both are', async () => {
    const { site } = setup();
    site.fetchImpl = (url) =>
      Promise.resolve(
        String(url).includes('/wc/store/')
          ? json({}, 403)
          : json([{ source_url: `${SITE}/b.jpg` }]),
      );
    expect(await site.find('hộp', 5)).toHaveLength(1);
    site.fetchImpl = () => Promise.resolve(json({}, 403));
    await expect(site.find('hộp', 5)).rejects.toThrow('HTTP 403');
  });
});

describe('openly licensed pictures', () => {
  it('asks only for licenses a shop may use and drops any other', async () => {
    const { free } = setup();
    let asked = '';
    const row = { id: ID, title: 'Box', creator: 'An', license_version: '4.0' };
    free.fetchImpl = (url) => {
      asked = String(url);
      return Promise.resolve(
        json({
          results: [
            { ...row, license: 'by', foreign_landing_url: 'https://x.org/1' },
            { ...row, license: 'by-nc' },
          ],
        }),
      );
    };
    const items = await free.find('gift box', 10);
    expect(new URL(asked).searchParams.get('license')).toBe('cc0,pdm,by,by-sa');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ license: 'by 4.0', creator: 'An' });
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

import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
} from '@nestjs/common';
import { SaveSiteImagesSchema, type WebImage } from '@seo/shared';
import { z } from 'zod';
import { toPlainText } from '../../core/catalog/html';
import { parse } from '../../core/common/parse';
import { FreeImagesService } from './free-images.service';
import { isLibraryFile } from './free-providers';
import { SiteImageIndex } from './site-image-index';
import { SiteImagesService } from './site-images.service';
import { WebImagesService } from './web-images.service';

const MAX_BYTES = 1_500_000;
const CLOCK_DRIFT_MS = 10 * 60_000;
const FindSchema = z.object({
  q: z.string().trim().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(20).default(20),
});
const WebSchema = z.object({
  q: z.string().trim().min(2).max(200),
  scope: z.enum(['web', 'site']).default('web'),
});
const LookSchema = z.object({ urls: z.array(z.url()).min(1).max(4) });

export type LookedImage =
  | { url: string; mimeType: string; data: string }
  | { url: string; error: string };

/** Finds pictures for an article: the company's own first, then openly licensed ones. */
@Controller('image-sources')
export class ImageSourcesController {
  /** Tests swap the fetcher. */
  fetchImpl: typeof fetch = fetch;

  constructor(
    private readonly site: SiteImagesService,
    private readonly free: FreeImagesService,
    private readonly index: SiteImageIndex,
    private readonly web: WebImagesService,
  ) {}

  @Get('site')
  async findSite(@Query() query: unknown) {
    const { q, limit } = parse(FindSchema, query);
    return { items: await this.site.find(q, limit) };
  }

  /** The Writer asks this when the website refuses to hand it the file. */
  @Get('site/listed')
  async listed(@Query('url') url?: string) {
    return {
      listed: typeof url === 'string' && (await this.site.listed(url)),
    };
  }

  /** How much of the website's picture list the tool keeps. */
  @Get('site/status')
  status() {
    return this.index.status();
  }

  /** The person's browser hands over the public picture list it has read. */
  @Post('site/index')
  async saveSite(@Body() body: unknown) {
    const { images, ...run } = parse(SaveSiteImagesSchema, body);
    if (Date.parse(run.startedAt) > Date.now() + CLOCK_DRIFT_MS)
      throw new BadRequestException('Giờ trên máy của bạn đang sai');
    await this.index.save({
      ...run,
      images: images
        .filter((i) => this.site.isSiteImage(i.url))
        .map((i) => ({ url: i.url, label: toPlainText(i.label) })),
    });
    return this.index.status();
  }

  /** Paid. `site`: only what Google knows of the company website, which may be used. */
  @Get('web')
  async findWeb(@Query() query: unknown): Promise<{ items: WebImage[] }> {
    const { q, scope } = parse(WebSchema, query);
    if (scope === 'site')
      return {
        items: this.site.keepSite(await this.web.find(this.site.within(q))),
      };
    const items = await this.web.find(q);
    return { items: items.filter((i) => !this.site.isSiteImage(i.url)) };
  }

  @Get('free')
  async findFree(@Query() query: unknown) {
    const { q, limit } = parse(FindSchema, query);
    return this.free.find(q, limit);
  }

  /** For the Writer: it keeps the file with the article. */
  @Get('free/item')
  freeItem(@Query('id') id?: string) {
    return this.free.item(typeof id === 'string' ? id : '');
  }

  @Post('look')
  async look(@Body() body: unknown): Promise<{ images: LookedImage[] }> {
    const { urls } = parse(LookSchema, body);
    if (urls.some((u) => !this.site.isSiteImage(u) && !isLibraryFile(u)))
      throw new BadRequestException(
        'Chỉ xem được previewUrl hoặc url từ kết quả tìm ảnh',
      );
    return { images: await Promise.all(urls.map((u) => this.download(u))) };
  }

  private async download(url: string): Promise<LookedImage> {
    try {
      const res = await this.fetchImpl(url, {
        // Another address could lead out of the two allowed places.
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) return { url, error: `HTTP ${res.status}` };
      const mimeType = res.headers.get('content-type')?.split(';')[0] ?? '';
      if (!/^image\/(?:png|jpeg|webp)$/.test(mimeType))
        return { url, error: 'Không phải ảnh PNG, JPEG hoặc WebP' };
      if (Number(res.headers.get('content-length')) > MAX_BYTES)
        return { url, error: 'Ảnh quá nặng để xem trước' };
      const data = Buffer.from(await res.arrayBuffer());
      if (data.length > MAX_BYTES)
        return { url, error: 'Ảnh quá nặng để xem trước' };
      return { url, mimeType, data: data.toString('base64') };
    } catch {
      return { url, error: 'Không tải được ảnh' };
    }
  }
}

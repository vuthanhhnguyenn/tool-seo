import { setTimeout as sleep } from 'node:timers/promises';
import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
} from '@nestjs/common';
import type { FreeImage, ImageSourceProblem } from '@seo/shared';
import { ENV, type Env } from '../../core/config/env';
import {
  freeProviders,
  type FreeProvider,
  isLibraryFile,
  type ReadJson,
} from './free-providers';

const DAY_MS = 24 * 60 * 60_000;
const MAX_CACHED = 500;
const MAX_FILE = 15_000_000;
const PER_LIBRARY = 10;
const TRIES = 4;
/** A longer wait than this means the quota is used up, not that calls came too close together. */
const LONGEST_WAIT_S = 5;
/** Wikimedia turns away callers that do not say what they are. */
const AGENT = 'seo-article-tool/1.0';

/** Pictures a shop may use, from several libraries. Each stays on its own when another is down. */
@Injectable()
export class FreeImagesService {
  /** Tests swap the fetcher. */
  fetchImpl: typeof fetch = fetch;
  private readonly providers: FreeProvider[];
  /** Pixabay asks for a day; for the others it saves their free quota. */
  private readonly cache = new Map<
    string,
    { at: number; items: FreeImage[] }
  >();

  constructor(@Inject(ENV) env: Env) {
    this.providers = freeProviders(env);
  }

  async find(q: string, limit: number) {
    const unavailable: ImageSourceProblem[] = [];
    const lists = await Promise.all(
      this.providers.map((provider) =>
        this.search(provider, q).catch((error: Error) => {
          unavailable.push({ source: provider.name, reason: error.message });
          return [];
        }),
      ),
    );
    // One from each library in turn, so the first library does not fill the list.
    const longest = Math.max(...lists.map((list) => list.length));
    const items = Array.from({ length: longest }, (_, i) =>
      lists.flatMap((list) => list.slice(i, i + 1)),
    ).flat();
    return { items: items.slice(0, limit), unavailable };
  }

  /** The file and who to credit, for the Writer to keep. */
  async item(ref: string) {
    const [, name, id] = /^(\w+):([\w-]{1,64})$/.exec(ref) ?? [];
    const provider = this.providers.find((p) => p.id === name);
    if (!provider) throw new BadRequestException('Mã ảnh không hợp lệ');
    const found = await provider.item(id, this.read).catch((error: Error) => {
      throw new BadGatewayException(`${provider.name}: ${error.message}`);
    });
    if (!found || !isLibraryFile(found.fileUrl))
      throw new BadRequestException(
        'Giấy phép của ảnh này không cho dùng trên website bán hàng',
      );
    const res = await this.get(found.fileUrl, 60_000, {
      redirect: 'error',
    }).catch(() => null);
    if (!res?.ok || Number(res.headers.get('content-length')) > MAX_FILE)
      throw new BadGatewayException(`${provider.name} không gửi được file ảnh`);
    const data = Buffer.from(await res.arrayBuffer());
    if (data.length > MAX_FILE)
      throw new BadGatewayException('Ảnh này quá nặng, hãy chọn ảnh khác');
    return { credit: found.credit, data: data.toString('base64') };
  }

  private async search(provider: FreeProvider, q: string) {
    const key = `${provider.id} ${q.toLowerCase()}`;
    const saved = this.cache.get(key);
    if (saved && Date.now() - saved.at < DAY_MS) return saved.items;
    const items = await provider.search(q, PER_LIBRARY, this.read);
    if (this.cache.size >= MAX_CACHED) this.cache.clear();
    this.cache.set(key, { at: Date.now(), items });
    return items;
  }

  /** Waits as long as the library asks when it says calls come too close together. */
  private async get(url: string, timeout: number, init?: RequestInit) {
    for (let tried = 1; ; tried++) {
      const res = await this.fetchImpl(url, {
        ...init,
        headers: { 'user-agent': AGENT, ...init?.headers },
        signal: AbortSignal.timeout(timeout),
      });
      const wait = Number(res.headers.get('retry-after'));
      if (
        res.status !== 429 ||
        tried === TRIES ||
        !(wait > 0 && wait <= LONGEST_WAIT_S)
      )
        return res;
      await sleep(wait * 1000);
    }
  }

  private readonly read: ReadJson = async (url, init) => {
    const res = await this.get(url.toString(), 20_000, init).catch(() => {
      throw new Error('không trả lời');
    });
    if (res.status === 429) throw new Error('đã hết lượt tìm, thử lại sau');
    if (res.status === 401 || res.status === 403)
      throw new Error('từ chối máy chủ của tool hoặc khóa API sai');
    if (!res.ok) throw new Error(`lỗi HTTP ${res.status}`);
    return (await res.json()) as unknown;
  };
}

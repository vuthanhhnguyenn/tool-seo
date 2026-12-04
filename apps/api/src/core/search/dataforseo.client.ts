// Google Ads search volume through DataForSEO. One call is one price, up to 1000 keywords.
import { z } from 'zod';
import type {
  IdeasAnswer,
  IdeasSource,
  VolumeAnswer,
  VolumeSource,
} from './volume';

const BASE = 'https://api.dataforseo.com/v3/keywords_data/google_ads/';
const VIETNAM = 2704;

const answer = z.object({
  status_code: z.number(),
  status_message: z.string().optional(),
  cost: z.number().optional(),
  tasks: z
    .array(
      z.object({
        status_code: z.number(),
        status_message: z.string().optional(),
        result: z
          .array(
            z.object({
              keyword: z.string(),
              search_volume: z.number().nullable().optional(),
            }),
          )
          .nullable()
          .optional(),
      }),
    )
    .nullable()
    .optional(),
});

const KNOWN: Record<number, string> = {
  40100: 'Sai API login hoặc password của DataForSEO',
  40104: 'Tài khoản DataForSEO chưa được xác minh (vào app.dataforseo.com)',
  40200: 'Tài khoản DataForSEO đã hết tiền',
  40210: 'Tài khoản DataForSEO không đủ tiền',
};

export class VolumeError extends Error {}

const explain = (code: number, message = '') =>
  new VolumeError(KNOWN[code] ?? `DataForSEO lỗi ${code}: ${message}`);

export class DataForSeoClient implements VolumeSource, IdeasSource {
  constructor(
    private readonly login: string,
    private readonly password: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async volumes(keywords: string[]): Promise<VolumeAnswer> {
    const result = await this.post('search_volume/live', { keywords });
    return {
      cost: result.cost,
      volumes: new Map(
        result.items.map((r) => [
          r.keyword.normalize('NFC'),
          r.search_volume ?? null,
        ]),
      ),
    };
  }

  /** What people search around the seeds, from Google Ads, biggest first. */
  async ideas(seeds: string[]): Promise<IdeasAnswer> {
    const result = await this.post('keywords_for_keywords/live', {
      keywords: seeds,
      sort_by: 'search_volume',
    });
    return {
      cost: result.cost,
      ideas: result.items.map((r) => ({
        keyword: r.keyword.normalize('NFC'),
        volume: r.search_volume ?? null,
      })),
    };
  }

  private async post(path: string, task: object) {
    if (!this.login.trim() || !this.password.trim())
      throw new VolumeError('Chưa có DATAFORSEO_LOGIN và DATAFORSEO_PASSWORD');
    const token = Buffer.from(`${this.login}:${this.password}`).toString(
      'base64',
    );
    // No retry: a call that timed out may already have been charged.
    let body: unknown;
    try {
      const res = await this.fetchImpl(BASE + path, {
        method: 'POST',
        headers: {
          authorization: `Basic ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify([
          { ...task, location_code: VIETNAM, language_code: 'vi' },
        ]),
        signal: AbortSignal.timeout(90_000),
      });
      body = await res.json();
    } catch {
      throw new VolumeError('Không đọc được câu trả lời của DataForSEO');
    }
    const parsed = answer.safeParse(body);
    if (!parsed.success) throw new VolumeError('DataForSEO trả về dữ liệu lạ');
    const { data } = parsed;
    if (data.status_code !== 20000)
      throw explain(data.status_code, data.status_message);
    const task0 = data.tasks?.[0];
    if (!task0 || task0.status_code !== 20000)
      throw explain(task0?.status_code ?? 0, task0?.status_message);
    return { cost: data.cost ?? 0, items: task0.result ?? [] };
  }
}

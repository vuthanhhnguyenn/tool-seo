import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { isIP } from 'node:net';
import { z } from 'zod';
import { ENV, type Env } from '../../core/config/env';
import { CompetitorRepo } from './competitor.repo';

const SERPItemSchema = z
  .object({
    type: z.string(),
    rank_group: z.number().int().positive(),
    rank_absolute: z.number().int().positive().nullable().optional(),
    url: z.string().url(),
    title: z.string().nullable().optional(),
  })
  .passthrough();

const RankedKeywordItemSchema = z
  .object({
    keyword_data: z
      .object({
        keyword: z.string().min(1),
        keyword_info: z
          .object({
            search_volume: z.number().int().min(0).nullable().optional(),
          })
          .passthrough()
          .optional(),
      })
      .passthrough(),
    ranked_serp_element: z
      .object({
        serp_item: SERPItemSchema,
      })
      .passthrough(),
  })
  .passthrough();

const RankedKeywordsResponseSchema = z
  .object({
    status_code: z.number().int(),
    status_message: z.string().optional(),
    tasks: z
      .array(
        z
          .object({
            status_code: z.number().int(),
            status_message: z.string().optional(),
            result: z
              .array(
                z
                  .object({
                    items: z.array(RankedKeywordItemSchema).optional(),
                  })
                  .passthrough(),
              )
              .nullable()
              .optional(),
          })
          .passthrough(),
      )
      .min(1),
  })
  .passthrough();

const DATAFORSEO_RANKED_KEYWORDS_URL =
  'https://api.dataforseo.com/v3/dataforseo_labs/google/ranked_keywords/live';
const REQUEST_TIMEOUT_MS = 30_000;
const RESULT_LIMIT = 100;

export function normalizeCompetitorDomain(value: string): string {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    throw new BadRequestException('Domain không hợp lệ');
  }

  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port
  )
    throw new BadRequestException('Chỉ nhập domain công khai, không kèm cổng');

  const domain = url.hostname.toLowerCase().replace(/^www\./, '');
  const labels = domain.split('.');
  if (
    isIP(domain) ||
    labels.length < 2 ||
    labels.some(
      (label) =>
        label.length < 1 ||
        label.length > 63 ||
        !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i.test(label),
    )
  )
    throw new BadRequestException('Domain không hợp lệ');

  return domain;
}

@Injectable()
export class DomainKeywordsService {
  constructor(
    @Inject(ENV) private readonly env: Env,
    private readonly repo: CompetitorRepo,
  ) {}

  isConfigured(): boolean {
    return Boolean(
      this.env.DATAFORSEO_LOGIN.trim() && this.env.DATAFORSEO_PASSWORD.trim(),
    );
  }

  async analyzeRun(runId: number): Promise<void> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
    if (run.researchMode !== 'domain')
      throw new Error('Run này không phải nghiên cứu theo domain');
    if (!this.isConfigured())
      throw new Error(
        'Chưa cấu hình DATAFORSEO_LOGIN và DATAFORSEO_PASSWORD trong apps/api/.env',
      );

    const target = normalizeCompetitorDomain(run.focusKeyword);
    const keywords = await this.fetchRankedKeywords(target);
    const fetchedAt = new Date().toISOString();
    await this.repo.replaceDomainKeywords(
      runId,
      keywords.map((item) => ({
        keyword: item.keyword_data.keyword,
        rankGroup: item.ranked_serp_element.serp_item.rank_group,
        rankAbsolute: item.ranked_serp_element.serp_item.rank_absolute ?? null,
        searchVolume: item.keyword_data.keyword_info?.search_volume ?? null,
        url: item.ranked_serp_element.serp_item.url,
        title: item.ranked_serp_element.serp_item.title ?? null,
        provider: 'dataforseo',
        locationName: 'Vietnam',
        languageName: 'Vietnamese',
        fetchedAt,
      })),
    );
    await this.repo.setStatus(runId, 'done');
  }

  private async fetchRankedKeywords(target: string) {
    const auth = Buffer.from(
      `${this.env.DATAFORSEO_LOGIN}:${this.env.DATAFORSEO_PASSWORD}`,
    ).toString('base64');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
      const response = await fetch(DATAFORSEO_RANKED_KEYWORDS_URL, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([
          {
            target,
            location_name: 'Vietnam',
            language_name: 'Vietnamese',
            item_types: ['organic'],
            limit: RESULT_LIMIT,
          },
        ]),
        signal: controller.signal,
      });

      if (!response.ok)
        throw new Error(`DataForSEO trả về HTTP ${response.status}`);

      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        throw new Error('DataForSEO trả về JSON không hợp lệ');
      }

      const parsed = RankedKeywordsResponseSchema.safeParse(payload);
      if (!parsed.success)
        throw new Error('Phản hồi Ranked Keywords không đúng định dạng');

      const task = parsed.data.tasks[0];
      if (parsed.data.status_code !== 20000 || task.status_code !== 20000) {
        const code =
          task.status_code !== 20000
            ? task.status_code
            : parsed.data.status_code;
        const message = (
          task.status_message ??
          parsed.data.status_message ??
          'Yêu cầu không thành công'
        ).slice(0, 300);
        throw new Error(`DataForSEO lỗi ${code}: ${message}`);
      }

      return task.result?.flatMap((result) => result.items ?? []) ?? [];
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError')
        throw new Error('DataForSEO quá thời gian chờ 30 giây');
      throw error;
    } finally {
      clearTimeout(timeout);
    }
  }
}

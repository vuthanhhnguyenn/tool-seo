import { Injectable } from '@nestjs/common';
import {
  SerpDiscoverySchema,
  type SerpDiscovery,
  type SerpDiscoveryItem,
} from '@seo/shared';
import { SearchError } from '../../core/search/geekflare.client';
import { normalizeUrl } from '../../core/search/url';
import { SerpService } from '../../core/search/serp.service';
import { CompetitorRepo } from './competitor.repo';

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

@Injectable()
export class SerpDiscoveryService {
  constructor(
    private readonly repo: CompetitorRepo,
    private readonly serp: SerpService,
  ) {}

  async discover(runId: number): Promise<SerpDiscovery> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);

    await this.repo.setStatus(runId, 'serp_loading');
    try {
      const entry = await this.serp.get(run.focusKeyword, { minResults: 5 });
      const results: SerpDiscoveryItem[] = entry.results
        .filter((item) => /^https?:\/\//i.test(item.url))
        .map((item, index) => {
          const url = item.url.trim();
          return {
            url,
            normalizedUrl: normalizeUrl(url),
            domain: domainOf(url),
            title: item.title.trim(),
            snippet: item.snippet.trim(),
            position:
              Number.isInteger(item.position) && item.position > 0
                ? item.position
                : index + 1,
          };
        });

      await this.repo.replaceSerpPages(
        runId,
        results.map((item) => ({
          url: item.url,
          domain: item.domain,
          title: item.title,
          snippet: item.snippet,
          position: item.position,
        })),
      );

      if (results.length === 0) {
        await this.repo.addNote(runId, 'SERP không trả kết quả organic');
        await this.repo.setStatus(runId, 'partial');
      } else {
        await this.repo.setStatus(runId, 'awaiting_selection');
      }

      return SerpDiscoverySchema.parse({
        runId,
        query: run.focusKeyword,
        cached: entry.cached,
        fetchedAt: entry.fetchedAt,
        results,
      });
    } catch (error) {
      let message: string;
      if (error instanceof SearchError) {
        message =
          error.code === 'NO_CREDIT'
            ? 'Đã hết điểm Geekflare'
            : error.code === 'NO_KEY'
              ? 'Chưa cấu hình GEEKFLARE_API_KEY'
              : error.message;
      } else {
        message = error instanceof Error ? error.message : 'Lỗi không xác định';
      }
      await this.repo.addNote(runId, `SERP lỗi: ${message}`);
      await this.repo.setStatus(runId, 'failed', message);
      throw error;
    }
  }
}

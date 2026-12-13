import { Injectable } from '@nestjs/common';
import {
  SerpDiscoverySchema,
  type SerpDiscovery,
  type SerpDiscoveryItem,
} from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';
import { SearchError } from '../../core/search/geekflare.client';
import { normalizeUrl } from '../../core/search/url';
import { SerpService } from '../../core/search/serp.service';
import { CompetitorRepo } from './competitor.repo';
import { isDirectCompetitorDomain } from './sitemap-explorer.service';

const MIN_DIRECT_COMPETITOR_DOMAINS = 3;

function domainOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function buildSupplementaryQuery(focusKeyword: string): string {
  const norm = deaccent(focusKeyword);
  if (/\b(?:gia si|bao gia|san xuat|xuong|dong hang)\b/.test(norm)) {
    return `${focusKeyword.trim()} nhà sản xuất`;
  }
  return `${focusKeyword.trim()} giá sỉ`;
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

      // When primary SERP returns too few direct competitor websites (e.g. only Shopee/Điện Máy Xanh
      // or a short Geekflare response), run 1 supplementary commercial query to pull real competitor domains.
      const directDomains = new Set(
        results
          .map((r) => r.domain)
          .filter((d) => isDirectCompetitorDomain(d)),
      );
      if (
        results.length > 0 &&
        directDomains.size < MIN_DIRECT_COMPETITOR_DOMAINS
      ) {
        const extraQuery = buildSupplementaryQuery(run.focusKeyword);
        try {
          const extra = await this.serp.get(extraQuery, { minResults: 5 });
          const seenUrls = new Set(results.map((r) => r.normalizedUrl));
          let addedCount = 0;
          let nextPos = results.length + 1;
          for (const item of extra.results) {
            if (!/^https?:\/\//i.test(item.url)) continue;
            const url = item.url.trim();
            const domain = domainOf(url);
            if (!isDirectCompetitorDomain(domain)) continue;
            const normUrl = normalizeUrl(url);
            if (seenUrls.has(normUrl)) continue;
            seenUrls.add(normUrl);
            results.push({
              url,
              normalizedUrl: normUrl,
              domain,
              title: item.title.trim(),
              snippet: item.snippet.trim(),
              position: nextPos++,
            });
            directDomains.add(domain);
            addedCount += 1;
          }
          if (addedCount > 0) {
            await this.repo.addNote(
              runId,
              `SERP gốc ít website đối thủ trực tiếp (nhiều sàn TMĐT/bán lẻ lớn); đã tự bổ sung thêm ${addedCount} trang đối thủ từ truy vấn "${extraQuery}".`,
            );
          }
        } catch {
          // Keep initial SERP results if supplementary lookup fails
        }
      }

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

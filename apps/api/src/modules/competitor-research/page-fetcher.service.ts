import { Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { MAX_COMPETITOR_URLS_PER_RUN } from '@seo/shared';
import { CompetitorRepo } from './competitor.repo';

export const MAX_CRAWL_BYTES = 5 * 1024 * 1024;
export const CRAWL_TIMEOUT_MS = 8_000;
export const ROBOTS_TIMEOUT_MS = 3_000;
export const MAX_REDIRECTS = 5;
export const MAX_SELECTED_URLS = MAX_COMPETITOR_URLS_PER_RUN;
export const CRAWL_CONCURRENT = 6;

/** Enough for the longest guides; a page past this is cut at a line end. */
export const MAX_READING_CHARS = 14_000;

export type CrawlResult = {
  url: string;
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  pageType:
    'blog' | 'product' | 'category' | 'marketplace' | 'other' | 'unknown';
  httpStatus: number | null;
  wordCount: number | null;
  contentExcerpt?: string | null;
  contentText?: string | null;
  publishedAt?: string | null;
  schemaTypes?: string[];
  crawlError: string | null;
  fetchedAt: string | null;
  sections: { tag: 'h1' | 'h2' | 'h3'; text: string; position: number }[];
};

export function isPrivateIp(address: string): boolean {
  if (isIP(address) === 4) {
    const parts = address.split('.').map(Number);
    return (
      parts[0] === 0 ||
      parts[0] === 10 ||
      parts[0] === 127 ||
      (parts[0] === 169 && parts[1] === 254) ||
      (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
      (parts[0] === 192 && parts[1] === 168) ||
      (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) ||
      parts[0] >= 224
    );
  }
  if (isIP(address) === 6) {
    const lower = address.toLowerCase();
    if (lower.startsWith('::ffff:')) {
      const ipv4 = lower.slice(7);
      return ipv4.includes('.') ? isPrivateIp(ipv4) : false;
    }
    return (
      lower === '::1' ||
      lower === '::' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('ff')
    );
  }
  return false;
}

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/gi, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10)),
    );

const plainText = (html: string) =>
  decodeEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  )
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();

const extractTag = (html: string, tag: 'title' | 'h1') => {
  const match = html.match(
    new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'),
  );
  return match ? plainText(match[1]) || null : null;
};

export function extractMetaDescription(html: string): string | null {
  const match =
    html.match(
      /<meta\b[^>]*name=["']description["'][^>]*content=["']([^"']+)["'][^>]*>/i,
    ) ??
    html.match(
      /<meta\b[^>]*content=["']([^"']+)["'][^>]*name=["']description["'][^>]*>/i,
    );
  return match ? plainText(match[1]) || null : null;
}

export function extractSchemaTypes(html: string): string[] {
  const types = new Set<string>();
  const scriptRe =
    /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const collect = (node: unknown) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) collect(item);
      return;
    }
    const obj = node as Record<string, unknown>;
    const rawType = obj['@type'];
    if (typeof rawType === 'string' && rawType.trim()) {
      types.add(rawType.trim());
    } else if (Array.isArray(rawType)) {
      for (const t of rawType)
        if (typeof t === 'string' && t.trim()) types.add(t.trim());
    }
    if (Array.isArray(obj['@graph'])) collect(obj['@graph']);
  };
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    try {
      collect(JSON.parse(match[1]));
    } catch {
      /* malformed JSON-LD ignored */
    }
  }
  return [...types];
}

/** The latest day the page gives for itself in its meta tags or JSON-LD; a day in the future is a mistake. */
export function pageDate(html: string, now = new Date()): string | null {
  const days = [
    ...html.matchAll(
      /"date(?:Modified|Published)"\s*:\s*"(\d{4}-\d{2}-\d{2})/g,
    ),
    ...html.matchAll(
      /<meta\b(?=[^>]*(?:published_time|modified_time))[^>]*content=["'](\d{4}-\d{2}-\d{2})/gi,
    ),
  ]
    .map((m) => m[1])
    .filter((day) => day <= now.toISOString().slice(0, 10));
  return days.sort().at(-1) ?? null;
}

/** Remove non-content UI chrome (scripts, nav, sidebar, footer, modals/forms) before text/heading extraction. */
function stripNonContentBlocks(html: string): string {
  let out = html;
  // Run twice to catch nested blocks such as <form> inside <footer> or <aside>
  for (let i = 0; i < 2; i++) {
    out = out.replace(
      /<(script|style|noscript|template|nav|aside|footer|form|dialog)\b[^>]*>[\s\S]*?<\/\1>/gi,
      ' ',
    );
  }
  return out;
}

/** The body of a page line by line, headings marked with #, so the AI can read it the way a reader does. */
export function readingText(html: string): string {
  const regions = [
    ...html.matchAll(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/gi),
  ].map((m) => m[2]);
  const lines = (part: string) => {
    const seen = new Set<string>();
    return stripNonContentBlocks(part)
      .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi, ' ')
      .replace(
        /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi,
        (_m, level: string, text: string) =>
          `\n${'#'.repeat(Number(level))} ${text.replace(/<br\b[^>]*>/gi, ' ')}\n`,
      )
      .replace(/<li\b[^>]*>/gi, '\n- ')
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(
        /<(?:br|\/?(?:p|div|li|ul|ol|tr|table|section|dt|dd))\b[^>]*>/gi,
        '\n',
      )
      .split('\n')
      .map((line) => plainText(line).replace(/(?:\s*\|)+$/, ''))
      .filter((line) => {
        // Menus and cards repeat; the first copy is enough.
        if (!/[\p{L}\p{N}]/u.test(line) || seen.has(line)) return false;
        seen.add(line);
        return true;
      })
      .join('\n');
  };
  const main = regions
    .map(lines)
    .reduce((best, text) => (text.length > best.length ? text : best), '');
  // Some themes wrap each related post in <article>; the real body is then outside.
  const text = main.length >= 1500 ? main : lines(html);
  if (text.length <= MAX_READING_CHARS) return text;
  const cut = text.slice(0, MAX_READING_CHARS);
  return cut.slice(0, Math.max(cut.lastIndexOf('\n'), MAX_READING_CHARS / 2));
}

export function extractPage(html: string): {
  title: string | null;
  metaDescription: string | null;
  h1: string | null;
  wordCount: number;
  contentExcerpt: string | null;
  schemaTypes: string[];
  sections: CrawlResult['sections'];
} {
  const title = extractTag(html, 'title');
  const metaDescription = extractMetaDescription(html);
  const schemaTypes = extractSchemaTypes(html);

  const mainRegion =
    html.match(/<(article|main)\b[^>]*>([\s\S]*?)<\/\1>/i)?.[2] ?? null;
  const cleanedMain = stripNonContentBlocks(mainRegion ?? html).replace(
    /<header\b[^>]*>[\s\S]*?<\/header>/gi,
    ' ',
  );
  const text = plainText(cleanedMain);
  const wordCount = text
    ? (text.normalize('NFC').match(/\S+/gu)?.length ?? 0)
    : 0;
  const contentExcerpt = text ? text.slice(0, 1500) : null;

  // Prefer headings inside <article>/<main> (minus forms/nav/footer/modals); fall back to full page minus site chrome
  const headingCandidatesInMain = mainRegion
    ? stripNonContentBlocks(mainRegion)
    : null;
  const headingHtml =
    headingCandidatesInMain && /<h[1-3]\b/i.test(headingCandidatesInMain)
      ? headingCandidatesInMain
      : stripNonContentBlocks(html).replace(
          /<header\b[^>]*>[\s\S]*?<\/header>/gi,
          ' ',
        );

  const h1 =
    extractTag(headingHtml, 'h1') ??
    extractTag(stripNonContentBlocks(html), 'h1');

  const sections: CrawlResult['sections'] = [];
  const heading = /<(h1|h2|h3)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;
  let position = 0;
  while ((match = heading.exec(headingHtml)) !== null) {
    const value = plainText(match[2]);
    if (value) {
      sections.push({
        tag: match[1].toLowerCase() as 'h1' | 'h2' | 'h3',
        text: value,
        position,
      });
      position++;
    }
  }

  return {
    title,
    metaDescription,
    h1,
    wordCount,
    contentExcerpt,
    schemaTypes,
    sections,
  };
}

export function inferPageType(url: string): CrawlResult['pageType'] {
  const path = new URL(url).pathname.toLowerCase();
  if (/\/(san-pham|product|products)\//.test(path)) return 'product';
  if (/\/(danh-muc|category|categories)\//.test(path)) return 'category';
  if (/shopee|lazada|tiki|amazon/.test(path)) return 'marketplace';
  if (/\/(blog|tin-tuc|bai-viet|post)\//.test(path)) return 'blog';
  return 'unknown';
}

@Injectable()
export class PageFetcherService {
  private robotsCache = new Map<string, boolean>();
  public fetchImpl: typeof fetch = fetch;

  constructor(private readonly repo: CompetitorRepo) {}

  private async validatePublicUrl(url: string): Promise<URL> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('URL không hợp lệ');
    }
    if (!['http:', 'https:'].includes(parsed.protocol))
      throw new Error('Chỉ cho phép HTTP hoặc HTTPS');
    if (parsed.username || parsed.password)
      throw new Error('URL không được chứa credential');

    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname === 'metadata.google.internal' ||
      hostname === 'metadata.azure.internal'
    )
      throw new Error('Chặn địa chỉ nội bộ');

    if (isIP(hostname)) {
      if (isPrivateIp(hostname)) throw new Error('Chặn địa chỉ private');
      return parsed;
    }

    try {
      const addresses = await lookup(hostname, { all: true, verbatim: true });
      if (!addresses.length) throw new Error('Không phân giải được hostname');
      if (addresses.some((entry) => isPrivateIp(entry.address)))
        throw new Error('Hostname phân giải tới địa chỉ private');
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error('Không phân giải được hostname');
    }
    return parsed;
  }

  private async fetchRedirectSafe(
    initialUrl: string,
    timeoutMs = CRAWL_TIMEOUT_MS,
  ): Promise<{ response: Response; finalUrl: string }> {
    let current = initialUrl;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const parsed = await this.validatePublicUrl(current);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response: Response;
      try {
        response = await this.fetchImpl(parsed.toString(), {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'user-agent': 'HupunaSEOCompetitorCrawler/1.0',
            accept: 'text/html,*/*',
          },
        });
      } catch (error) {
        if (controller.signal.aborted) throw new Error('Request timeout');
        throw error;
      } finally {
        clearTimeout(timer);
      }

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect không có Location');
        current = new URL(location, parsed).toString();
        continue;
      }
      return { response, finalUrl: parsed.toString() };
    }
    throw new Error('Vượt giới hạn redirect');
  }

  private async robotsAllows(url: string): Promise<boolean> {
    const parsed = await this.validatePublicUrl(url);
    const origin = `${parsed.protocol}//${parsed.host}`;
    if (this.robotsCache.has(origin)) return this.robotsCache.get(origin)!;

    try {
      const result = await this.fetchRedirectSafe(
        `${origin}/robots.txt`,
        ROBOTS_TIMEOUT_MS,
      );
      const robots = result.response.ok ? await result.response.text() : '';
      let applies = false;
      let allowed = true;
      for (const line of robots.split(/\r?\n/)) {
        const [rawKey, rawValue = ''] = line.split(':');
        const key = rawKey.trim().toLowerCase();
        const value = rawValue.trim();
        if (key === 'user-agent') {
          if (applies) {
            applies = false;
            if (value === '*') applies = true;
          } else if (value === '*') applies = true;
        } else if (applies && key === 'disallow' && value) {
          if (parsed.pathname.startsWith(value)) allowed = false;
        } else if (applies && key === 'allow' && value) {
          if (parsed.pathname.startsWith(value)) allowed = true;
        }
      }
      this.robotsCache.set(origin, allowed);
      return allowed;
    } catch {
      this.robotsCache.set(origin, true);
      return true;
    }
  }

  async crawlUrls(
    runId: number,
    urls: string[],
    onProgress?: (completed: number, total: number) => void | Promise<void>,
  ): Promise<CrawlResult[]> {
    const list = urls.slice(0, MAX_SELECTED_URLS);
    if (list.length === 0) return [];
    const results: CrawlResult[] = [];
    for (let start = 0; start < list.length; start += CRAWL_CONCURRENT) {
      const batch = list.slice(start, start + CRAWL_CONCURRENT);
      const batchResults = await Promise.all(
        batch.map((url) => this.crawlOne(runId, url)),
      );
      results.push(...batchResults);
      await onProgress?.(
        Math.min(start + batch.length, list.length),
        list.length,
      );
    }
    return results;
  }

  async crawlRun(
    runId: number,
    onProgress?: (completed: number, total: number) => void | Promise<void>,
  ): Promise<CrawlResult[]> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);
    const urls = run.selectedUrls.slice(0, MAX_SELECTED_URLS);
    if (urls.length < 1) throw new Error('Chưa chọn URL đối thủ');

    await this.repo.setStatus(runId, 'crawling');
    const results = await this.crawlUrls(runId, urls, onProgress);

    const successes = results.filter((result) => !result.crawlError).length;
    await this.repo.setStatus(
      runId,
      successes === 0
        ? 'partial'
        : successes === results.length
          ? 'done'
          : 'partial',
    );
    return results;
  }

  /** Fetches and reads one public page; nothing is saved. Throws with the reason when it cannot. */
  async fetchPage(url: string): Promise<CrawlResult> {
    const fetchedAt = new Date().toISOString();
    if (!(await this.robotsAllows(url)))
      throw new Error('robots.txt không cho phép crawl URL này');

    const { response, finalUrl } = await this.fetchRedirectSafe(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (contentLength > MAX_CRAWL_BYTES)
      throw new Error('HTML vượt giới hạn 5 MB');

    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > MAX_CRAWL_BYTES)
      throw new Error('HTML vượt giới hạn 5 MB');

    const contentType = response.headers.get('content-type') ?? '';
    const charset =
      contentType.match(/charset=([^\s;]+)/i)?.[1]?.toLowerCase() ?? '';
    let encoding = charset;
    if (!['utf-8', 'utf8'].includes(encoding)) {
      if (encoding === 'iso-8859-1') encoding = 'windows-1252';
      if (encoding === 'windows-1258') encoding = 'windows-1258';
      if (!encoding) encoding = 'utf-8';
    }
    let html: string;
    try {
      html = new TextDecoder(encoding).decode(bytes);
    } catch {
      html = new TextDecoder('utf-8').decode(bytes);
    }

    if (!/<(?:html|body|main|article)\b/i.test(html))
      throw new Error('Trang không có nội dung HTML có thể crawl');

    const extracted = extractPage(html);
    if (extracted.wordCount === 0)
      throw new Error('Không trích xuất được nội dung trang');

    return {
      url: finalUrl,
      title: extracted.title,
      metaDescription: extracted.metaDescription,
      h1: extracted.h1,
      pageType: inferPageType(finalUrl),
      httpStatus: response.status,
      wordCount: extracted.wordCount,
      contentExcerpt: extracted.contentExcerpt,
      contentText: readingText(html),
      publishedAt: pageDate(html),
      schemaTypes: extracted.schemaTypes,
      crawlError: null,
      fetchedAt,
      sections: extracted.sections,
    };
  }

  async crawlOne(runId: number, url: string): Promise<CrawlResult> {
    const fetchedAt = new Date().toISOString();
    try {
      const result = await this.fetchPage(url);
      await this.repo.saveCrawl(runId, url, result);
      return result;
    } catch (error) {
      const result: CrawlResult = {
        url,
        title: null,
        metaDescription: null,
        h1: null,
        pageType: 'unknown',
        httpStatus: null,
        wordCount: null,
        crawlError:
          error instanceof Error ? error.message : 'Không crawl được trang',
        fetchedAt,
        sections: [],
      };
      await this.repo.saveCrawl(runId, url, result);
      await this.repo.addNote(
        runId,
        `Crawl lỗi "${url}": ${result.crawlError}`,
      );
      return result;
    }
  }
}

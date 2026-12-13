const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_SITEMAP_BYTES = 20 * 1024 * 1024;
const MAX_SITEMAP_TARGET_URLS = 10_000;
const MAX_CHILD_SITEMAPS = 12;
const MAX_SITEMAP_FILES = MAX_CHILD_SITEMAPS + 1;
const MAX_SITEMAP_REQUESTS = 24;
const MAX_CRAWL_MS = 30_000;
const SITEMAP_TIMEOUT_MS = 8_000;
const ROBOTS_TIMEOUT_MS = 4_000;
const MAX_REDIRECTS = 4;
const MAX_ROBOTS_BYTES = 256 * 1024;

type CrawlBudget = {
  bytes: number;
  requests: number;
  deadline: number;
  exhausted: boolean;
};

export type SitemapTargetSnapshot = { urls: string[]; syncedAt: string };

function normalizeHost(value: string): string | null {
  try {
    return new URL(
      value.includes('://') ? value : `https://${value}`,
    ).hostname.toLowerCase();
  } catch {
    return null;
  }
}

export function allowedSiteHosts(siteUrl: string): string[] {
  const host = normalizeHost(siteUrl);
  if (!host) return [];
  const root = host.startsWith('www.') ? host.slice(4) : host;
  const labels = root.split('.');
  const aliases = labels.length <= 3 ? [`www.${root}`] : [];
  return [...new Set([root, ...aliases])];
}

/** Keep only configured site URLs and collapse common canonical variants. */
export function normalizeTargets(
  urls: string[],
  allowedHosts: string[],
): string[] {
  const hosts = new Set(allowedHosts.map(normalizeHost).filter(Boolean));
  const canonicalHost = allowedHosts.map(normalizeHost).find(Boolean);
  if (!canonicalHost) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of urls) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      continue;
    }
    const host = url.hostname.toLowerCase();
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !hosts.has(host) ||
      url.username ||
      url.password ||
      !hasDefaultPort(url)
    ) {
      continue;
    }

    url.hostname = canonicalHost;
    url.hash = '';
    url.pathname = url.pathname.replace(/\/+$/, '') || '/';
    for (const key of [...url.searchParams.keys()])
      if (/^(utm_[^=]+|fbclid|gclid)$/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    const normalized = url.toString();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
    }
  }
  return out;
}

function decodeXml(value: string): string | null {
  let invalidEntity = false;
  const decode = (code: number) => {
    const result = decodeCodePoint(code);
    if (result === null) invalidEntity = true;
    return result ?? '';
  };
  const decoded = value
    .replace(/&#(\d+);/g, (_, code: string) => decode(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code: string) =>
      decode(Number.parseInt(code, 16)),
    )
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
  return invalidEntity ? null : decoded;
}

function decodeCodePoint(code: number): string | null {
  if (
    !Number.isInteger(code) ||
    code < 1 ||
    code > 0x10ffff ||
    (code >= 0xd800 && code <= 0xdfff)
  ) {
    return null;
  }
  return String.fromCodePoint(code);
}

function hasDefaultPort(url: URL): boolean {
  return (
    url.port === '' ||
    (url.protocol === 'http:' && url.port === '80') ||
    (url.protocol === 'https:' && url.port === '443')
  );
}

function sitemapLocations(xml: string): string[] | null {
  if (!/<(?:[\w.-]+:)?(?:urlset|sitemapindex)\b/i.test(xml)) return null;
  const locations = [
    ...xml.matchAll(
      /<(?:[\w.-]+:)?loc\b[^>]*>([\s\S]*?)<\/(?:[\w.-]+:)?loc\s*>/gi,
    ),
  ].map((match) => decodeXml(match[1].trim()));
  if (locations.some((value) => value === null)) return null;
  return locations.filter((value): value is string => Boolean(value));
}

function sitemapDirectives(robots: string): string[] {
  return robots
    .split(/\r?\n/)
    .map((line) => line.match(/^\s*sitemap\s*:\s*(\S+)/i)?.[1])
    .filter((value): value is string => Boolean(value));
}

async function readAllowedText(
  value: string,
  allowedHosts: string[],
  fetchImpl: typeof fetch,
  budget: CrawlBudget,
  maxBytes: number,
  timeoutMs: number,
): Promise<string | null> {
  const allowed = new Set(allowedHosts.map(normalizeHost).filter(Boolean));
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      !allowed.has(url.hostname.toLowerCase()) ||
      url.username ||
      url.password ||
      !hasDefaultPort(url)
    ) {
      return null;
    }
    if (
      budget.exhausted ||
      Date.now() >= budget.deadline ||
      budget.requests >= MAX_SITEMAP_REQUESTS
    ) {
      budget.exhausted = true;
      return null;
    }
    let response: Response;
    try {
      budget.requests++;
      response = await fetchImpl(url.toString(), {
        redirect: 'manual',
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(timeoutMs, budget.deadline - Date.now())),
        ),
      });
    } catch {
      return null;
    }
    let finalUrl: URL;
    try {
      finalUrl = response.url ? new URL(response.url) : url;
    } catch {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (
      !['http:', 'https:'].includes(finalUrl.protocol) ||
      !allowed.has(finalUrl.hostname.toLowerCase()) ||
      finalUrl.username ||
      finalUrl.password ||
      !hasDefaultPort(finalUrl)
    ) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      await response.body?.cancel().catch(() => {});
      if (!location) return null;
      try {
        url = new URL(location, url);
      } catch {
        return null;
      }
      continue;
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return null;
    }
    const contentLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      budget.exhausted = true;
      await response.body?.cancel().catch(() => {});
      return null;
    }
    if (!response.body) return '';

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    try {
      while (true) {
        const { done, value: chunk } = await reader.read();
        if (done) break;
        bytes += chunk.byteLength;
        if (
          bytes > maxBytes ||
          budget.bytes + bytes > MAX_TOTAL_SITEMAP_BYTES
        ) {
          budget.exhausted = true;
          await reader.cancel();
          return null;
        }
        chunks.push(chunk);
      }
    } catch {
      await reader.cancel().catch(() => {});
      return null;
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // The stream is already canceled or failed.
      }
    }
    budget.bytes += bytes;
    const body = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      body.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(body);
  }
  return null;
}

/** Read sitemap URLs without following redirects outside the configured site. */
export async function fetchSitemapTargets(
  siteUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string[] | null> {
  const allowedHosts = allowedSiteHosts(siteUrl);
  if (allowedHosts.length === 0) return null;
  const base = new URL(siteUrl);
  const budget: CrawlBudget = {
    bytes: 0,
    requests: 0,
    deadline: Date.now() + MAX_CRAWL_MS,
    exhausted: false,
  };
  const robots = await readAllowedText(
    new URL('/robots.txt', base).toString(),
    allowedHosts,
    fetchImpl,
    budget,
    MAX_ROBOTS_BYTES,
    ROBOTS_TIMEOUT_MS,
  );
  const directives = robots ? sitemapDirectives(robots) : [];
  const roots = normalizeTargets(
    directives.length
      ? directives
      : [
          new URL('/sitemap_index.xml', base).toString(),
          new URL('/wp-sitemap.xml', base).toString(),
          new URL('/sitemap.xml', base).toString(),
        ],
    allowedHosts,
  );
  if (roots.length === 0 || roots.length > MAX_CHILD_SITEMAPS) return null;

  let filesRead = 0;
  const visited = new Set<string>();
  const readTree = async (
    sitemapUrl: string,
    depth: number,
  ): Promise<string[] | null> => {
    const [normalized] = normalizeTargets([sitemapUrl], allowedHosts);
    if (!normalized || depth > 2) return null;
    if (visited.has(normalized)) return [];
    visited.add(normalized);
    if (++filesRead > MAX_SITEMAP_FILES) {
      budget.exhausted = true;
      return null;
    }
    const xml = await readAllowedText(
      sitemapUrl,
      allowedHosts,
      fetchImpl,
      budget,
      MAX_SITEMAP_BYTES,
      SITEMAP_TIMEOUT_MS,
    );
    if (xml === null) return null;
    const locations = sitemapLocations(xml);
    if (locations === null) return null;
    if (/<(?:[\w.-]+:)?urlset\b/i.test(xml)) {
      if (locations.length > MAX_SITEMAP_TARGET_URLS) return null;
      const targets = normalizeTargets(locations, allowedHosts);
      return locations.length > 0 && targets.length === 0 ? null : targets;
    }

    const children = normalizeTargets(locations, allowedHosts);
    if (children.length === 0) return locations.length === 0 ? [] : null;
    if (children.length > MAX_CHILD_SITEMAPS) return null;
    const pages: string[] = [];
    for (const child of children) {
      const result = await readTree(child, depth + 1);
      if (result === null) return null;
      pages.push(...result);
      if (pages.length > MAX_SITEMAP_TARGET_URLS) return null;
    }
    return normalizeTargets(pages, allowedHosts);
  };

  const allTargets: string[] = [];
  let readAny = false;
  for (const root of roots) {
    if (budget.exhausted) return null;
    const result = await readTree(root, 0);
    if (result === null) continue;
    readAny = true;
    allTargets.push(...result);
  }
  return readAny ? normalizeTargets(allTargets, allowedHosts) : null;
}

export function configuredTargets(
  value: string,
  allowedHosts: string[],
): string[] | null {
  const urls = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (urls.length === 0) return null;
  const normalized = normalizeTargets(urls, allowedHosts);
  return normalized.length > 0 && normalized.length <= MAX_SITEMAP_TARGET_URLS
    ? normalized
    : null;
}

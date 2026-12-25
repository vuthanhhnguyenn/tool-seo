import { Injectable } from '@nestjs/common';
import { lookup } from 'node:dns/promises';
import { gunzipSync } from 'node:zlib';
import {
  MAX_COMPETITOR_URLS_PER_RUN,
  type CompetitorDomainStatus,
  type CompetitorSitemapBucket,
} from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';
import { normalizeUrl } from '../../core/search/url';
import { CompetitorRepo } from './competitor.repo';
import { normalizeCompetitorDomain } from './domain-keywords.service';
import { isPrivateIp } from './page-fetcher.service';
import { detectUnrequestedLocation } from './vn-location';

export const DEFAULT_TOP_COMPETITOR_DOMAINS = 5;
export const MAX_SUBPAGES_PER_DOMAIN = 30;
export const MAX_CRAWL_SUBPAGES_PER_DOMAIN = 7;
export const MAX_CHILD_SITEMAPS_PER_DOMAIN = 12;
export const SITEMAP_TIMEOUT_MS = 8_000;
export const ROBOTS_SITEMAP_TIMEOUT_MS = 4_000;
export const MAX_SITEMAP_BYTES = 5 * 1024 * 1024;
const DOMAIN_CONCURRENCY = 3;
const CHILD_SITEMAP_CONCURRENCY = 4;

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

/** Non-competitor platforms/news/marketplaces + own domain excluded from direct competitor website selection. */
export const NON_COMPETITOR_DOMAINS = new Set([
  'hupuna.com',
  'shopee.vn',
  'lazada.vn',
  'tiki.vn',
  'sendo.vn',
  'chotot.com',
  'amazon.com',
  'alibaba.com',
  '1688.com',
  'facebook.com',
  'm.facebook.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'instagram.com',
  'zalo.me',
  'wikipedia.org',
  'vi.wikipedia.org',
  'en.wikipedia.org',
  'vnexpress.net',
  'dantri.com.vn',
  'tuoitre.vn',
  'thanhnien.vn',
  'cafef.vn',
  '24h.com.vn',
  'tinhte.vn',
  'topcv.vn',
  'vietnamworks.com',
  'vieclam24h.vn',
  'websosanh.vn',
  'thegioididong.com',
  'dienmayxanh.com',
  'bachhoaxanh.com',
  'cellphones.com.vn',
  'fptshop.com.vn',
  'hoanghamobile.com',
  'nguyenkim.com',
  'mediamart.vn',
  'phongvu.vn',
  'gearvn.com',
  'hacom.vn',
  'anphatpc.com.vn',
  'meta.vn',
  'hasaki.vn',
  'concung.com',
  'fahasa.com',
  'vatgia.com',
  'pinterest.com',
  'reddit.com',
  'linkedin.com',
]);

const SKIP_SITEMAP_RE =
  /(?:image|img|photo|video|author|writer|user|tag|post_tag|product_tag|attachment|testimonial|feedback|review|comment|misc|news-sitemap-archive)/i;

const JUNK_URL_PATH_RE =
  /(?:^|\/)(?:cart|gio-hang|checkout|thanh-toan|account|tai-khoan|login|dang-nhap|register|dang-ky|search|tim-kiem|tag|tags|author|tac-gia|chinh-sach|policy|dieu-khoan|terms|privacy|lien-he|contact|gioi-thieu|about|ve-chung-toi|tuyen-dung|career|recruitment|wp-admin|wp-content|wp-includes|wp-json|feed|comments|page\/\d+|huong-dan-mua|huong-dan-thanh-toan)(?:\/|$)/i;

const ASSET_EXT_RE =
  /\.(?:jpg|jpeg|png|gif|webp|svg|ico|pdf|doc|docx|xls|xlsx|zip|rar|mp4|mp3|css|js|xml|json)$/i;

const STOP_TOKENS = new Set([
  'la',
  'gi',
  'va',
  'cua',
  'cho',
  'tai',
  'o',
  'dau',
  'gia',
  're',
  'mua',
  'ban',
  'cac',
  'nhung',
  'mot',
  'voi',
  'trong',
  'tren',
  'duoi',
  'nhu',
  'the',
  'nao',
  'co',
  'khong',
  'tot',
  'nhat',
  'uy',
  'tin',
  'hcm',
  'tphcm',
  'ha',
  'noi',
  'sai',
  'gon',
  'vn',
  'viet',
  'nam',
  'cach',
  'chon',
  'huong',
  'dan',
  'si',
  'le',
  'cao',
  'cap',
  'dep',
  'top',
  'review',
  'so',
  'sanh',
  'dia',
  'chi',
  'noi',
  've',
  'de',
  'duoc',
  'bi',
]);

/** Common Vietnamese deaccented homograph compounds that collide with packaging terms in accent-less URL slugs. */
const HOP_HOMOGRAPH_RE =
  /\b(?:ket|phu|tong|phoi|truong|hon|tap|thich|tuong|dung|tich|quy|giao|lien|sanh|xung|to|phuc|bat|khong)\s+hop\b|\bhop\s+(?:tac|dong|ly|le|tuoi|menh|phong\s+thuy|mau|nhau|nhat|thuc|phap|chuan|gu|dang|mat|vai|da|quan|kim|chat|thanh|thoi|xuong|am)\b/g;

const GIAY_HOMOGRAPH_RE =
  /\b(?:doi|di|mang|mua|phoi|giat|buoc|day|de|lot|tu|ke|hop)\s+giay\s+(?:the\s+thao|sneaker|da|cao\s+got|tay|luoi|boot|bot|chay\s+bo|bong\s+da|nam|nu|dep|vai|bup\s+be|sandal)\b|\bgiay\s+(?:the\s+thao|sneaker|cao\s+got|tay|luoi|boot|bot|chay\s+bo|bong\s+da|nam|nu|dep|bup\s+be|sandal|oxford|loafer|slip\s+on|chinh\s+hang|real|rep)\b|\b(?:vai|mot|hai|ba|5|10|30|60)\s+giay\b/g;

const DO_HOMOGRAPH_RE =
  /\b(?:bi|dau|mau|den|tao|son|hoa|ca\s+chua|thit|ruou|vang|la|da|mat|moi|go|nhiet|toc|chieu|muc|cap|cuong|nong|kinh|can|so|duong|huyet)\s+do\b|\bdo\s+(?:tuoi|tham|dam|nhat|am|cung|ben|day|rong|cao|dai|sau|chinh\s+xac|huyet\s+ap|nhiet|chieu\s+cao|can\s+nang)\b/g;

const XE_HOMOGRAPH_RE =
  /\bxe\s+(?:canh\s+sat|cuu\s+hoa|cuu\s+thuong|cuu\s+ho|bon|nang|may|o\s+to|oto|tai|dap|dien|hoi|cong\s+trinh|do\s+choi|mo\s+hinh|dau\s+keo|cau|lu|ui|xuc|rac|bus|buyt|khach|ba\s+gac|day|lan|scooter|tang|dua|ben|tron|ky\s+su|keo|cho|container|ban\s+tai|suv|sedan|boc\s+thep)\b|\b(?:do\s+choi|mo\s+hinh|banh|lai|rua|sua|phu\s+tung|dau|guong|den)\s+xe\b/g;

const MO_HOMOGRAPH_RE =
  /\bmo\s+(?:hinh|phong|ta|to|cua|duoc\s+(?:hai|2|4|bon)\s+cua|bung|noi\s+tang)\b|\b(?:giam|tan|hut|dot|lam|kinh|decal)\s+mo\b/g;

/** Clear non-packaging toy/vehicle e-commerce slugs on multi-category sites (e.g. v1688.vn) unless requested in the seed keyword. */
const OFF_TOPIC_ECOMMERCE_SLUG_RE =
  /\b(?:do\s+choi|be\s+trai|be\s+gai|chay\s+cot|mo\s+hinh\s+cong\s+truong|xe\s+canh\s+sat|xe\s+cuu\s+hoa|xe\s+tang|xe\s+cong\s+trinh|xe\s+bon\s+tron|xe\s+nang\s+hang|xe\s+may\s+(?:dao|khoan|dong\s+coc)|bup\s+be|lego)\b/;

function sanitizeSlugHomographs(
  slugNormalized: string,
  focusKeyword: string,
): string {
  const accentedSeed = focusKeyword.toLowerCase().normalize('NFC');
  let cleaned = slugNormalized;
  if (/\bhộp\b/.test(accentedSeed) && !/\bhợp\b/.test(accentedSeed)) {
    cleaned = cleaned.replace(HOP_HOMOGRAPH_RE, ' ');
  }
  if (
    /\bgiấy\b/.test(accentedSeed) &&
    !/\b(?:giày|giây)\b/.test(accentedSeed)
  ) {
    cleaned = cleaned.replace(GIAY_HOMOGRAPH_RE, ' ');
  }
  if (/\bđồ\b/.test(accentedSeed) && !/\b(?:đỏ|độ|đo)\b/.test(accentedSeed)) {
    cleaned = cleaned.replace(DO_HOMOGRAPH_RE, ' ');
  }
  if (/\bxé\b/.test(accentedSeed) && !/\bxe\b/.test(accentedSeed)) {
    cleaned = cleaned.replace(XE_HOMOGRAPH_RE, ' ');
  }
  if (/\bmở\b/.test(accentedSeed) && !/\b(?:mô|mỡ|mờ)\b/.test(accentedSeed)) {
    cleaned = cleaned.replace(MO_HOMOGRAPH_RE, ' ');
  }
  return cleaned.replace(/\s+/g, ' ').trim();
}

/** Packaging industry synonym families so "hộp carton" also finds "/thung-carton-..." sub-pages. */
const SYNONYM_FAMILIES: string[][] = [
  ['hop', 'thung'],
  ['keo', 'dinh'],
  ['pe', 'chit', 'boc'],
  ['xop', 'bong'],
];

/** Feature-level phrase synonym families so "hộp xé mở nhanh" also finds "/hop-carton-day-keo-..." and "/hop-giay-duong-xe-rang-cua-..." sub-pages. */
const FEATURE_PHRASE_SYNONYMS: readonly {
  triggers: readonly string[];
  phrases: readonly string[];
}[] = [
  {
    triggers: ['xe mo', 'xe', 'day keo', 'rang cua', 'tear strip'],
    phrases: [
      'xe mo',
      'day keo',
      'rang cua',
      'duong xe',
      'de xe',
      'tear strip',
      'khong can bang keo',
      'khong can dao',
    ],
  },
  {
    triggers: ['tru tron', 'ong tron'],
    phrases: ['tru tron', 'hinh tru', 'ong tron', 'ong giay'],
  },
  {
    triggers: ['nap gai', 'nap cai'],
    phrases: ['nap gai', 'nap cai', 'nap gap'],
  },
  {
    triggers: ['chong soc'],
    phrases: ['chong soc', 'xop hoi', 'xop no', 'bong khi', 'tui khi'],
  },
];

export type RawSitemapEntry = {
  url: string;
  lastmod: string | null;
  bucket: CompetitorSitemapBucket;
  anchorText?: string | null;
};

export type ScoredSubpage = {
  url: string;
  domain: string;
  title: string | null;
  lastmod: string | null;
  bucket: CompetitorSitemapBucket;
  relevanceScore: number;
  source: 'sitemap' | 'internal_link';
};

export type DomainCandidate = {
  domain: string;
  serpPosition: number | null;
  serpUrl: string | null;
  serpCount: number;
};

export type DomainExploreResult = {
  domain: string;
  serpPosition: number | null;
  serpUrl: string | null;
  sitemapStatus: CompetitorDomainStatus;
  sitemapUrl: string | null;
  totalSitemapUrls: number;
  subpages: ScoredSubpage[];
  note: string | null;
};

export function isDirectCompetitorDomain(domain: string): boolean {
  const clean = domain.toLowerCase().replace(/^www\./, '');
  if (!clean || !clean.includes('.')) return false;
  if (NON_COMPETITOR_DOMAINS.has(clean)) return false;
  for (const blocked of NON_COMPETITOR_DOMAINS) {
    if (clean.endsWith(`.${blocked}`)) return false;
  }
  return true;
}

/** Places whose pages hold no article to read: marketplaces, social networks, job boards, our own site. */
const UNREADABLE_DOMAINS = [
  'hupuna.com',
  'shopee.vn',
  'lazada.vn',
  'tiki.vn',
  'sendo.vn',
  'chotot.com',
  'amazon.com',
  'alibaba.com',
  'aliexpress.com',
  '1688.com',
  'made-in-china.com',
  'ebay.com',
  'etsy.com',
  'facebook.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'instagram.com',
  'pinterest.com',
  'linkedin.com',
  'reddit.com',
  'quora.com',
  'x.com',
  'twitter.com',
  'zalo.me',
  'topcv.vn',
  'vietnamworks.com',
  'vieclam24h.vn',
  'websosanh.vn',
];
export const MAX_TOP_PAGES = 12;

export function isReadablePage(url: string): boolean {
  if (!URL.canParse(url)) return false;
  const { hostname, pathname } = new URL(url);
  if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|jpe?g|png|webp|mp4)$/i.test(pathname))
    return false;
  const host = hostname.toLowerCase();
  return !UNREADABLE_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
}

/** The pages that rank for the keyword, best first; these are read before any sitemap page. */
export function topPageUrls(
  pages: { url: string; position: number | null }[],
  max = MAX_TOP_PAGES,
): string[] {
  return pages
    .filter((p) => p.position !== null && isReadablePage(p.url))
    .sort((a, b) => a.position! - b.position!)
    .slice(0, max)
    .map((p) => p.url);
}

/** A translated copy of a Vietnamese page tells nothing new. */
const isTranslatedCopy = (url: string) =>
  URL.canParse(url) &&
  /^\/(?:en|zh|cn|ja|jp|ko|kr)(?:\/|$)/i.test(new URL(url).pathname);

/** Pick Top N direct competitor websites from SERP pages, sorted by best SERP rank and frequency. */
export function pickDirectCompetitorDomains(
  serpPages: { url: string; domain: string; position: number | null }[],
  maxDomains = DEFAULT_TOP_COMPETITOR_DOMAINS,
): DomainCandidate[] {
  const grouped = new Map<string, DomainCandidate>();
  for (const page of serpPages) {
    const domain = page.domain.toLowerCase().replace(/^www\./, '');
    if (!domain) continue;
    const pos = page.position ?? 999;
    const prev = grouped.get(domain);
    if (!prev) {
      grouped.set(domain, {
        domain,
        serpPosition: page.position,
        serpUrl: page.url,
        serpCount: 1,
      });
    } else {
      prev.serpCount += 1;
      if (pos < (prev.serpPosition ?? 999)) {
        prev.serpPosition = page.position;
        prev.serpUrl = page.url;
      }
    }
  }

  const all = [...grouped.values()].sort(
    (a, b) =>
      (a.serpPosition ?? 999) - (b.serpPosition ?? 999) ||
      b.serpCount - a.serpCount,
  );
  const direct = all.filter((d) => isDirectCompetitorDomain(d.domain));
  return direct.slice(0, maxDomains);
}

export function classifySitemapUrlBucket(url: string): CompetitorSitemapBucket {
  const lower = url.toLowerCase();
  if (
    /(?:blog|post|news|article|tin-tuc|bai-viet|kien-thuc|cam-nang|chia-se)/.test(
      lower,
    )
  ) {
    return 'blog';
  }
  if (
    /(?:collection|category|danh-muc|product_cat|product-category|nhom-san-pham)/.test(
      lower,
    )
  ) {
    return 'category';
  }
  if (/(?:product|san-pham|sp\/)/.test(lower)) {
    return 'product';
  }
  if (/(?:page-sitemap|sitemap_pages|\/pages\/)/.test(lower)) {
    return 'page';
  }
  return 'other';
}

export function inferUrlBucket(
  url: string,
  sitemapBucket: CompetitorSitemapBucket,
): CompetitorSitemapBucket {
  if (sitemapBucket !== 'other') return sitemapBucket;
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (
      /\/(?:blog|blogs|tin-tuc|bai-viet|kien-thuc|news|post|posts|cam-nang)\//.test(
        path,
      )
    ) {
      return 'blog';
    }
    if (
      /\/(?:collection|collections|danh-muc|category|product-category)\//.test(
        path,
      )
    ) {
      return 'category';
    }
    if (/\/(?:product|products|san-pham|sp)\//.test(path)) {
      return 'product';
    }
    if (/\/(?:page|pages)\//.test(path)) {
      return 'page';
    }
  } catch {
    // ignore invalid URL
  }
  return 'other';
}

const decodeXmlEntities = (raw: string) =>
  raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .trim();

/** Parse `<sitemapindex>` child sitemap `<loc>` URLs. */
export function parseSitemapIndex(xml: string): string[] {
  const urls: string[] = [];
  const blockRe = /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(xml)) !== null) {
    const locMatch = m[1].match(/<loc\b[^>]*>([\s\S]*?)<\/loc>/i);
    if (!locMatch) continue;
    const loc = decodeXmlEntities(locMatch[1]);
    if (/^https?:\/\//i.test(loc)) urls.push(loc);
  }
  return urls;
}

/** Parse `<urlset>` `<url>` entries (`loc` + optional `lastmod`). */
export function parseSitemapUrlset(
  xml: string,
  bucket: CompetitorSitemapBucket,
): RawSitemapEntry[] {
  const entries: RawSitemapEntry[] = [];
  const blockRe = /<url\b[^>]*>([\s\S]*?)<\/url>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(xml)) !== null) {
    const block = m[1];
    const locMatch = block.match(/<loc\b[^>]*>([\s\S]*?)<\/loc>/i);
    if (!locMatch) continue;
    const loc = decodeXmlEntities(locMatch[1]);
    if (!/^https?:\/\//i.test(loc)) continue;
    const lastmodMatch = block.match(/<lastmod\b[^>]*>([\s\S]*?)<\/lastmod>/i);
    const lastmod = lastmodMatch ? decodeXmlEntities(lastmodMatch[1]) : null;
    entries.push({
      url: loc,
      lastmod: lastmod || null,
      bucket: inferUrlBucket(loc, bucket),
    });
  }
  return entries;
}

/** Extract `Sitemap:` directives from a robots.txt body. */
export function parseRobotsSitemaps(robotsTxt: string): string[] {
  const result: string[] = [];
  for (const line of robotsTxt.split(/\r?\n/)) {
    const trimmed = line.replace(/#.*$/, '').trim();
    const match = trimmed.match(/^sitemap\s*:\s*(https?:\/\/\S+)$/i);
    if (match) result.push(match[1].trim());
  }
  return result;
}

/** Extract same-domain internal links from HTML when sitemap.xml is missing or blocked. */
export function extractInternalLinks(
  html: string,
  baseUrl: string,
  domain: string,
): RawSitemapEntry[] {
  const seen = new Set<string>();
  const entries: RawSitemapEntry[] = [];
  const linkRe = /<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null) {
    const rawHref = m[1].trim();
    if (
      !rawHref ||
      rawHref.startsWith('javascript:') ||
      rawHref.startsWith('mailto:') ||
      rawHref.startsWith('tel:')
    ) {
      continue;
    }
    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
        continue;
      }
      const host = resolved.hostname.toLowerCase().replace(/^www\./, '');
      if (host !== domain) continue;
      resolved.hash = '';
      const cleanUrl = resolved.toString();
      const norm = normalizeUrl(cleanUrl);
      if (seen.has(norm)) continue;
      seen.add(norm);
      const anchor = m[2]
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      entries.push({
        url: cleanUrl,
        lastmod: null,
        bucket: inferUrlBucket(cleanUrl, 'other'),
        anchorText: anchor || null,
      });
    } catch {
      // skip invalid href
    }
  }
  return entries;
}

function tokenizeNormalized(text: string): string[] {
  return deaccent(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function expandTokenSynonyms(token: string): string[] {
  for (const family of SYNONYM_FAMILIES) {
    if (family.includes(token)) return family;
  }
  return [token];
}

function slugTextOf(url: string): string {
  try {
    const parsed = new URL(url);
    const path = decodeURIComponent(parsed.pathname)
      .replace(/\.(?:html?|php|aspx?)$/i, '')
      .replace(/[/_-]+/g, ' ')
      .trim();
    return path;
  } catch {
    return '';
  }
}

function isJunkSubpageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    const path = parsed.pathname;
    if (!path || path === '/' || path.length < 3) return true;
    if (ASSET_EXT_RE.test(path)) return true;
    if (JUNK_URL_PATH_RE.test(path)) return true;
    if (
      parsed.search &&
      /[?&](?:sort|filter|order|page|paged|s|q|utm_)=/i.test(parsed.search)
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

/**
 * Filter and score sitemap/internal URLs against a focus keyword.
 * When `focusKeyword` is empty (pure domain scan), ranks by content bucket + recency.
 */
export function filterAndScoreSubpages(
  entries: RawSitemapEntry[],
  domain: string,
  focusKeyword: string,
  source: 'sitemap' | 'internal_link',
  maxSubpages = MAX_SUBPAGES_PER_DOMAIN,
): ScoredSubpage[] {
  const kwTokens = tokenizeNormalized(focusKeyword);
  const coreTokens = kwTokens.filter((t) => !STOP_TOKENS.has(t));
  const matchTokens = coreTokens.length > 0 ? coreTokens : kwTokens;
  const kwPhrase = kwTokens.join(' ');

  // Precompute contiguous bigrams (including packaging synonym variants) for multi-word queries
  const headBigrams: string[] = [];
  const allBigrams: string[] = [];
  for (let i = 0; i < matchTokens.length - 1; i++) {
    const leftVariants = expandTokenSynonyms(matchTokens[i]);
    const rightVariants = expandTokenSynonyms(matchTokens[i + 1]);
    for (const left of leftVariants) {
      for (const right of rightVariants) {
        const bg = `${left} ${right}`;
        allBigrams.push(bg);
        if (i === 0) headBigrams.push(bg);
      }
    }
  }
  const paddedKwPhrase = ` ${kwPhrase} `;
  const featureAliases: string[] = [];
  for (const fam of FEATURE_PHRASE_SYNONYMS) {
    if (fam.triggers.some((tr) => paddedKwPhrase.includes(` ${tr} `))) {
      for (const ph of fam.phrases) {
        if (!featureAliases.includes(ph)) featureAliases.push(ph);
      }
    }
  }

  const nowMs = Date.now();
  const seen = new Set<string>();
  const scored: ScoredSubpage[] = [];

  for (const entry of entries) {
    if (isJunkSubpageUrl(entry.url)) continue;
    const normUrl = normalizeUrl(entry.url);
    if (seen.has(normUrl)) continue;
    seen.add(normUrl);

    const slugText = slugTextOf(entry.url);
    // Skip local doorway pages (e.g. /in-hop-giay-binh-chanh, /...-can-gio, /...-nha-be)
    // unless the user's focus keyword itself explicitly targets that location.
    if (
      matchTokens.length > 0 &&
      detectUnrequestedLocation(slugText, focusKeyword) !== null
    ) {
      continue;
    }
    const combinedText = entry.anchorText
      ? `${slugText} ${entry.anchorText}`
      : slugText;
    const slugWordCount = tokenizeNormalized(slugText).length;
    const rawSlugNormalized = tokenizeNormalized(combinedText).join(' ');
    // Skip obvious non-packaging toy/vehicle e-commerce slugs on multi-category sites
    // unless the user's focus keyword itself asks for those terms.
    if (
      matchTokens.length > 0 &&
      OFF_TOPIC_ECOMMERCE_SLUG_RE.test(rawSlugNormalized) &&
      !OFF_TOPIC_ECOMMERCE_SLUG_RE.test(kwPhrase)
    ) {
      continue;
    }
    const slugNormalized =
      matchTokens.length > 0
        ? sanitizeSlugHomographs(rawSlugNormalized, focusKeyword)
        : rawSlugNormalized;
    const urlTokens = new Set(slugNormalized ? slugNormalized.split(' ') : []);

    let score = 0;

    if (matchTokens.length > 0) {
      let matchedCount = 0;
      let exactCount = 0;
      let headMatched = false;
      for (let i = 0; i < matchTokens.length; i++) {
        const token = matchTokens[i];
        if (urlTokens.has(token)) {
          matchedCount += 1;
          exactCount += 1;
          if (i === 0) headMatched = true;
        } else {
          const synonyms = expandTokenSynonyms(token);
          if (synonyms.some((syn) => urlTokens.has(syn))) {
            matchedCount += 1;
            if (i === 0) headMatched = true;
          }
        }
      }

      if (matchedCount === 0) continue;
      const paddedSlug = ` ${slugNormalized} `;
      const hasHeadBigram = headBigrams.some((bg) =>
        paddedSlug.includes(` ${bg} `),
      );
      const hasFeatureAlias = featureAliases.some((ph) =>
        paddedSlug.includes(` ${ph} `),
      );
      const hasAnyBigram =
        hasHeadBigram ||
        hasFeatureAlias ||
        allBigrams.some((bg) => paddedSlug.includes(` ${bg} `));

      // Require both tokens on 2-word queries (e.g. "hộp carton" / "thùng carton")
      if (matchTokens.length === 2 && matchedCount < 2) continue;

      // On 3+ word queries (e.g. "hộp giấy đựng đồ ăn", "hộp xé mở nhanh"), require the head
      // product noun PLUS either a contiguous bigram, a packaging feature synonym phrase,
      // full core-token match, or >= 60% overlap on compact slugs.
      if (matchTokens.length >= 3) {
        if (!headMatched) continue;
        if (!hasFeatureAlias && matchedCount < 2) continue;
        const minOverlap = Math.ceil(matchTokens.length * 0.6);
        if (!hasAnyBigram) {
          if (slugWordCount > 10 && matchedCount < matchTokens.length) continue;
          if (matchedCount < minOverlap) continue;
        }
      }

      if (kwPhrase && paddedSlug.includes(` ${kwPhrase} `)) {
        score += 52;
      } else if (matchedCount === matchTokens.length) {
        score += exactCount === matchTokens.length ? 44 : 38;
      } else {
        score += Math.round((matchedCount / matchTokens.length) * 30);
        if (hasHeadBigram) score += 12;
        else if (hasAnyBigram) score += 6;
      }
    } else {
      // Domain-only scan without filter keyword: start with base score
      score += 30;
    }

    // Content bucket priority (SEO blogs & topic articles rank highest, followed by categories/products)
    if (entry.bucket === 'blog') score += 22;
    else if (entry.bucket === 'category') score += 14;
    else if (entry.bucket === 'product') score += 10;
    else if (entry.bucket === 'page') score += 4;
    else score += 8;

    // Ideal topic slug length (3..12 words)
    if (slugWordCount >= 3 && slugWordCount <= 12) score += 8;

    // Recency bonus from <lastmod>
    if (entry.lastmod) {
      const ts = Date.parse(entry.lastmod);
      if (!Number.isNaN(ts)) {
        const ageDays = (nowMs - ts) / (1000 * 60 * 60 * 24);
        if (ageDays >= 0 && ageDays <= 365) score += 6;
        else if (ageDays > 365 && ageDays <= 730) score += 3;
      }
    }

    // Readable fallback title from anchor or slug (replaced by real accented <title> once crawled)
    const fallbackTitle =
      entry.anchorText && entry.anchorText.length >= 4
        ? entry.anchorText.slice(0, 120)
        : null;

    scored.push({
      url: entry.url,
      domain,
      title: fallbackTitle,
      lastmod: entry.lastmod,
      bucket: entry.bucket,
      relevanceScore: Math.min(100, score),
      source,
    });
  }

  return scored
    .sort((a, b) => {
      if (b.relevanceScore !== a.relevanceScore) {
        return b.relevanceScore - a.relevanceScore;
      }
      const aTime = a.lastmod ? Date.parse(a.lastmod) || 0 : 0;
      const bTime = b.lastmod ? Date.parse(b.lastmod) || 0 : 0;
      return bTime - aTime;
    })
    .slice(0, maxSubpages);
}

/**
 * Pick a balanced set of URLs to deep-crawl per domain:
 * always includes the SERP URL (if present) + top diverse blog/category/product sub-pages.
 */
export function selectUrlsToCrawl(
  results: DomainExploreResult[],
  maxPerDomain = MAX_CRAWL_SUBPAGES_PER_DOMAIN,
  maxTotal = MAX_COMPETITOR_URLS_PER_RUN,
  topPages: string[] = [],
): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();

  const pushUrl = (url: string | null) => {
    if (!url || picked.length >= maxTotal) return false;
    const norm = normalizeUrl(url);
    if (seen.has(norm)) return false;
    seen.add(norm);
    picked.push(url);
    return true;
  };

  // Pass 0: every page that ranks for the keyword, whatever its website
  for (const url of topPages) pushUrl(url);

  // Pass 1: always include each competitor's SERP landing page first
  for (const res of results) {
    pushUrl(res.serpUrl);
  }

  // Pass 2: pick diverse top sub-pages per domain (prioritizing blogs + categories + products)
  for (const res of results) {
    let addedForDomain = 0;
    const subpages = res.subpages.filter((s) => !isTranslatedCopy(s.url));
    const blogs = subpages.filter((s) => s.bucket === 'blog');
    const categories = subpages.filter((s) => s.bucket === 'category');
    const products = subpages.filter((s) => s.bucket === 'product');
    const others = subpages.filter(
      (s) =>
        s.bucket !== 'blog' &&
        s.bucket !== 'category' &&
        s.bucket !== 'product',
    );

    const quotaBatches = [
      blogs.slice(0, 4),
      categories.slice(0, 2),
      products.slice(0, 2),
      others.slice(0, 2),
      subpages,
    ];

    for (const batch of quotaBatches) {
      for (const item of batch) {
        if (addedForDomain >= maxPerDomain || picked.length >= maxTotal) break;
        if (pushUrl(item.url)) addedForDomain += 1;
      }
      if (addedForDomain >= maxPerDomain || picked.length >= maxTotal) break;
    }
  }

  return picked;
}

@Injectable()
export class SitemapExplorerService {
  /** Overridable in tests so no real network call is required. */
  fetchImpl: typeof fetch = fetch;
  lookupImpl: typeof lookup = lookup;

  constructor(private readonly repo: CompetitorRepo) {}

  private async assertSafeUrl(rawUrl: string): Promise<URL> {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Chỉ hỗ trợ http/https');
    }
    const resolved = await this.lookupImpl(parsed.hostname, { all: true });
    if (resolved.some((addr) => isPrivateIp(addr.address))) {
      throw new Error('URL nội bộ bị chặn (SSRF)');
    }
    return parsed;
  }

  private async fetchTextSafe(
    rawUrl: string,
    timeoutMs: number,
  ): Promise<{ ok: boolean; status: number; text: string; finalUrl: string }> {
    let current = rawUrl;
    for (let hop = 0; hop <= 4; hop++) {
      await this.assertSafeUrl(current);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await this.fetchImpl(current, {
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'user-agent': BROWSER_UA,
            accept:
              'application/xml, text/xml, text/html, text/plain;q=0.9, */*;q=0.8',
            'accept-language': 'vi-VN,vi;q=0.9,en;q=0.8',
          },
        });
        if (res.status >= 300 && res.status < 400) {
          const loc = res.headers.get('location');
          if (!loc) {
            return {
              ok: false,
              status: res.status,
              text: '',
              finalUrl: current,
            };
          }
          current = new URL(loc, current).toString();
          continue;
        }
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.byteLength > MAX_SITEMAP_BYTES) {
          return {
            ok: false,
            status: res.status,
            text: '',
            finalUrl: current,
          };
        }
        let bodyText: string;
        const isGzip =
          current.toLowerCase().endsWith('.gz') ||
          (buf.byteLength >= 2 && buf[0] === 0x1f && buf[1] === 0x8b);
        if (isGzip) {
          bodyText = gunzipSync(buf).toString('utf8');
        } else {
          bodyText = buf.toString('utf8');
        }
        return {
          ok: res.ok,
          status: res.status,
          text: bodyText,
          finalUrl: current,
        };
      } finally {
        clearTimeout(timer);
      }
    }
    return { ok: false, status: 0, text: '', finalUrl: current };
  }

  private async exploreDomainWebsite(
    candidate: DomainCandidate,
    focusKeyword: string,
  ): Promise<DomainExploreResult> {
    const domain = candidate.domain;
    const rootCandidates: string[] = [];

    // 1. Check robots.txt for Sitemap directives
    try {
      const robots = await this.fetchTextSafe(
        `https://${domain}/robots.txt`,
        ROBOTS_SITEMAP_TIMEOUT_MS,
      );
      if (robots.ok && robots.text) {
        for (const sm of parseRobotsSitemaps(robots.text)) {
          if (!rootCandidates.includes(sm)) rootCandidates.push(sm);
        }
      }
    } catch {
      // ignore robots.txt errors
    }

    for (const fallbackPath of [
      `https://${domain}/sitemap.xml`,
      `https://${domain}/sitemap_index.xml`,
      `https://${domain}/wp-sitemap.xml`,
    ]) {
      if (!rootCandidates.includes(fallbackPath)) {
        rootCandidates.push(fallbackPath);
      }
    }

    let activeSitemapUrl: string | null = null;
    const allEntries: RawSitemapEntry[] = [];
    let blockedStatus: number | null = null;

    for (const smUrl of rootCandidates) {
      try {
        const res = await this.fetchTextSafe(smUrl, SITEMAP_TIMEOUT_MS);
        if (!res.ok) {
          if (res.status === 403 || res.status === 429) {
            blockedStatus = res.status;
          }
          continue;
        }
        const xml = res.text;
        const hasIndex = /<sitemapindex\b/i.test(xml);
        const hasUrlset = /<urlset\b/i.test(xml);
        if (!hasIndex && !hasUrlset) continue;

        activeSitemapUrl = res.finalUrl;

        if (hasIndex) {
          const childUrls = parseSitemapIndex(xml)
            .filter((u) => !SKIP_SITEMAP_RE.test(u))
            .sort((a, b) => {
              const rank = (u: string) => {
                const bkt = classifySitemapUrlBucket(u);
                return bkt === 'blog'
                  ? 0
                  : bkt === 'category'
                    ? 1
                    : bkt === 'product'
                      ? 2
                      : bkt === 'page'
                        ? 3
                        : 4;
              };
              return rank(a) - rank(b);
            })
            .slice(0, MAX_CHILD_SITEMAPS_PER_DOMAIN);

          // Fetch child sitemaps with bounded concurrency
          for (
            let i = 0;
            i < childUrls.length;
            i += CHILD_SITEMAP_CONCURRENCY
          ) {
            const batch = childUrls.slice(i, i + CHILD_SITEMAP_CONCURRENCY);
            const settled = await Promise.allSettled(
              batch.map(async (childUrl) => {
                const childRes = await this.fetchTextSafe(
                  childUrl,
                  SITEMAP_TIMEOUT_MS,
                );
                if (!childRes.ok || !childRes.text) return [];
                const bucket = classifySitemapUrlBucket(childUrl);
                // Support nested sitemapindex (depth 2) if encountered
                if (/<sitemapindex\b/i.test(childRes.text)) {
                  const nested = parseSitemapIndex(childRes.text)
                    .filter((u) => !SKIP_SITEMAP_RE.test(u))
                    .slice(0, 3);
                  const nestedEntries: RawSitemapEntry[] = [];
                  for (const nUrl of nested) {
                    try {
                      const nRes = await this.fetchTextSafe(
                        nUrl,
                        SITEMAP_TIMEOUT_MS,
                      );
                      if (nRes.ok && /<urlset\b/i.test(nRes.text)) {
                        nestedEntries.push(
                          ...parseSitemapUrlset(
                            nRes.text,
                            classifySitemapUrlBucket(nUrl),
                          ),
                        );
                      }
                    } catch {
                      // ignore single nested sitemap failure
                    }
                  }
                  return nestedEntries;
                }
                if (/<urlset\b/i.test(childRes.text)) {
                  return parseSitemapUrlset(childRes.text, bucket);
                }
                return [];
              }),
            );
            for (const item of settled) {
              if (item.status === 'fulfilled') {
                allEntries.push(...item.value);
              }
            }
          }
        } else if (hasUrlset) {
          allEntries.push(
            ...parseSitemapUrlset(xml, classifySitemapUrlBucket(smUrl)),
          );
        }
        break;
      } catch {
        // try next root candidate
      }
    }

    if (activeSitemapUrl && allEntries.length > 0) {
      const matched = filterAndScoreSubpages(
        allEntries,
        domain,
        focusKeyword,
        'sitemap',
        MAX_SUBPAGES_PER_DOMAIN,
      );
      return {
        domain,
        serpPosition: candidate.serpPosition,
        serpUrl: candidate.serpUrl,
        sitemapStatus: matched.length > 0 ? 'ok' : 'empty',
        sitemapUrl: activeSitemapUrl,
        totalSitemapUrls: allEntries.length,
        subpages: matched,
        note:
          matched.length > 0
            ? `Đọc ${allEntries.length.toLocaleString('vi-VN')} URL từ sitemap, lọc được ${matched.length} trang con đúng chủ đề.`
            : `Đọc được ${allEntries.length.toLocaleString('vi-VN')} URL từ sitemap nhưng chưa có slug khớp trực tiếp từ khóa.`,
      };
    }

    // Fallback: extract internal links from the competitor's SERP landing page or homepage
    const fallbackSeedUrl = candidate.serpUrl ?? `https://${domain}/`;
    try {
      const htmlRes = await this.fetchTextSafe(
        fallbackSeedUrl,
        SITEMAP_TIMEOUT_MS,
      );
      if (htmlRes.ok && htmlRes.text) {
        const internalEntries = extractInternalLinks(
          htmlRes.text,
          htmlRes.finalUrl,
          domain,
        );
        const matched = filterAndScoreSubpages(
          internalEntries,
          domain,
          focusKeyword,
          'internal_link',
          MAX_SUBPAGES_PER_DOMAIN,
        );
        return {
          domain,
          serpPosition: candidate.serpPosition,
          serpUrl: candidate.serpUrl,
          sitemapStatus: matched.length > 0 ? 'fallback' : 'blocked',
          sitemapUrl: activeSitemapUrl,
          totalSitemapUrls: internalEntries.length,
          subpages: matched,
          note:
            matched.length > 0
              ? `Không đọc được sitemap${blockedStatus ? ` (HTTP ${blockedStatus})` : ''} — đã tự động lấy ${matched.length} trang con từ liên kết nội bộ.`
              : `Không đọc được sitemap${blockedStatus ? ` (HTTP ${blockedStatus})` : ''}; đang dùng trang SERP gốc.`,
        };
      }
    } catch {
      // ignore fallback network failure
    }

    return {
      domain,
      serpPosition: candidate.serpPosition,
      serpUrl: candidate.serpUrl,
      sitemapStatus: 'blocked',
      sitemapUrl: activeSitemapUrl,
      totalSitemapUrls: 0,
      subpages: [],
      note: blockedStatus
        ? `Website chặn đọc sitemap (HTTP ${blockedStatus}); giữ trang SERP gốc.`
        : 'Không tìm thấy hoặc không truy cập được sitemap.xml; giữ trang SERP gốc.',
    };
  }

  /**
   * Step 2 of keyword/cluster research: pick Top 5 direct competitor websites from SERP,
   * read each website's sitemap.xml (or internal links fallback), persist domains + matched sub-pages,
   * and return the balanced list of URLs to deep-crawl.
   */
  async exploreRunFromSerp(
    runId: number,
    onProgress?: (pct: number) => void | Promise<void>,
  ): Promise<{ domains: DomainExploreResult[]; urlsToCrawl: string[] }> {
    const run = await this.repo.run(runId);
    if (!run) throw new Error(`Không có lượt đối thủ ${runId}`);

    const serpPages = await this.repo.pages(runId);
    const domainCandidates = pickDirectCompetitorDomains(
      serpPages,
      DEFAULT_TOP_COMPETITOR_DOMAINS,
    );
    if (domainCandidates.length === 0) {
      if (serpPages.length > 0) {
        await this.repo.addNote(
          runId,
          'SERP chỉ trả về sàn TMĐT / chuỗi bán lẻ lớn (không có website đối thủ trực tiếp). Hãy thử từ khóa cụ thể hơn (VD: thêm "đóng hàng", "xốp hơi", "giá sỉ") hoặc bấm "+ Thêm domain" để soi trực tiếp web đối thủ.',
        );
      }
      return { domains: [], urlsToCrawl: topPageUrls(serpPages) };
    }

    await this.repo.setStatus(runId, 'sitemap_loading');
    const results: DomainExploreResult[] = [];

    for (let i = 0; i < domainCandidates.length; i += DOMAIN_CONCURRENCY) {
      const batch = domainCandidates.slice(i, i + DOMAIN_CONCURRENCY);
      const batchResults = await Promise.all(
        batch.map((cand) => this.exploreDomainWebsite(cand, run.focusKeyword)),
      );
      results.push(...batchResults);
      if (onProgress) {
        await onProgress(
          Math.round((results.length / domainCandidates.length) * 100),
        );
      }
    }

    for (const res of results) {
      await this.repo.upsertDomain({
        runId,
        domain: res.domain,
        serpPosition: res.serpPosition,
        serpUrl: res.serpUrl,
        sitemapStatus: res.sitemapStatus,
        sitemapUrl: res.sitemapUrl,
        totalSitemapUrls: res.totalSitemapUrls,
        matchedSubpageCount: res.subpages.length,
        crawledSubpageCount: 0,
        note: res.note,
      });
      await this.repo.upsertDiscoveredPages(
        runId,
        res.subpages.map((sp) => ({
          url: sp.url,
          domain: sp.domain,
          title: sp.title,
          snippet: null,
          position: null,
          source: sp.source,
          sitemapBucket: sp.bucket,
          lastmod: sp.lastmod,
          relevanceScore: sp.relevanceScore,
        })),
      );
    }

    const urlsToCrawl = selectUrlsToCrawl(
      results,
      MAX_CRAWL_SUBPAGES_PER_DOMAIN,
      MAX_COMPETITOR_URLS_PER_RUN,
      topPageUrls(serpPages),
    );

    // Fallback: if sitemap + SERP yielded nothing, fall back to raw top SERP pages
    const finalUrls =
      urlsToCrawl.length > 0
        ? urlsToCrawl
        : serpPages
            .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity))
            .slice(0, MAX_COMPETITOR_URLS_PER_RUN)
            .map((p) => p.url);

    return { domains: results, urlsToCrawl: finalUrls };
  }

  /**
   * Explore a single competitor domain directly via sitemap.xml (100% free):
   * used by both free Domain mode and `+ Thêm domain đối thủ` inside an existing run.
   */
  async exploreSingleDomain(
    runId: number,
    rawDomain: string,
    filterKeyword = '',
    maxCrawlForDomain = 18,
  ): Promise<{ result: DomainExploreResult; urlsToCrawl: string[] }> {
    const domain = normalizeCompetitorDomain(rawDomain);
    const result = await this.exploreDomainWebsite(
      {
        domain,
        serpPosition: null,
        serpUrl: `https://${domain}/`,
        serpCount: 0,
      },
      filterKeyword,
    );

    await this.repo.upsertDomain({
      runId,
      domain: result.domain,
      serpPosition: null,
      serpUrl: result.serpUrl,
      sitemapStatus: result.sitemapStatus,
      sitemapUrl: result.sitemapUrl,
      totalSitemapUrls: result.totalSitemapUrls,
      matchedSubpageCount: result.subpages.length,
      crawledSubpageCount: 0,
      note: result.note,
    });

    await this.repo.upsertDiscoveredPages(
      runId,
      result.subpages.map((sp) => ({
        url: sp.url,
        domain: sp.domain,
        title: sp.title,
        snippet: null,
        position: null,
        source: sp.source,
        sitemapBucket: sp.bucket,
        lastmod: sp.lastmod,
        relevanceScore: sp.relevanceScore,
      })),
    );

    const urlsToCrawl = selectUrlsToCrawl(
      [
        {
          ...result,
          // Don't waste a crawl slot on the bare homepage if we found real topic sub-pages
          serpUrl: result.subpages.length > 0 ? null : `https://${domain}/`,
        },
      ],
      maxCrawlForDomain,
      maxCrawlForDomain,
    );

    return { result, urlsToCrawl };
  }
}

// Per-URL page classification (kind + intent separated) from verifiable signals.
import type { Intent, PageKind } from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';

export type PageSignalInput = {
  url: string;
  domain: string;
  title: string | null;
  metaDescription: string | null;
  snippet: string | null;
  h1: string | null;
  headings: string[];
  contentExcerpt: string | null;
  schemaTypes: string[];
  wordCount: number | null;
  seedKeyword: string;
};

export type PageClassificationResult = {
  kind: PageKind;
  kindReason: string;
  intent: Intent | null;
  intentReason: string;
  confidence: number;
  method: 'rule' | 'ai';
  signals: string[];
  ambiguous: boolean;
};

const MARKETPLACE_DOMAINS = [
  'shopee.vn',
  'lazada.vn',
  'tiki.vn',
  'sendo.vn',
  'alibaba.com',
  'aliexpress.com',
  'amazon.com',
  '1688.com',
  'chotot.com',
];

const FORUM_DOMAINS = [
  'reddit.com',
  'quora.com',
  'voz.vn',
  'tinhte.vn',
  'webtretho.com',
  'otofun.net',
  'lamchame.com',
  'facebook.com',
  'threads.net',
];

const IRRELEVANT_DOMAINS = [
  'topcv.vn',
  'vietnamworks.com',
  'careerbuilder.vn',
  'vieclam24h.vn',
  'jobsgo.vn',
  'thuvienphapluat.vn',
  'luatvietnam.vn',
  'vi.wikipedia.org',
  'en.wikipedia.org',
  'dictionary.cambridge.org',
];

const IRRELEVANT_TEXT_PATTERNS: [RegExp, string][] = [
  [/\b(tuyen dung|viec lam|ung tuyen|nhan vien kinh doanh)\b/, 'tuyển dụng'],
  [
    /\b(chong tham nha ve sinh|chong tham san thuong|chong tham mai)\b/,
    'xây dựng/chống thấm',
  ],
  [
    /\b(thong tu|nghi dinh|van ban phap luat|ma hs code)\b/,
    'văn bản pháp luật',
  ],
];

const ACCENTED_STOP_TOKENS = new Set([
  'là',
  'gì',
  'và',
  'của',
  'cho',
  'tại',
  'ở',
  'đâu',
  'giá',
  'rẻ',
  'mua',
  'bán',
  'các',
  'những',
  'một',
  'với',
  'trong',
  'trên',
  'dưới',
  'như',
  'thế',
  'nào',
  'có',
  'không',
  'tốt',
  'nhất',
  'uy',
  'tín',
  'cách',
  'chọn',
  'hướng',
  'dẫn',
  'sỉ',
  'lẻ',
  'cao',
  'cấp',
  'đẹp',
  'top',
  'review',
  'so',
  'sánh',
  'địa',
  'chỉ',
  'nơi',
  'về',
  'để',
  'được',
  'bị',
  'hcm',
  'tphcm',
  'hà',
  'nội',
  'sài',
  'gòn',
  'việt',
  'nam',
]);

const ACCENTED_SYNONYMS: readonly (readonly string[])[] = [
  ['hộp', 'thùng', 'carton', 'box'],
  ['giấy', 'kraft', 'carton'],
  ['keo', 'dính'],
  ['pe', 'chít', 'màng'],
  ['xốp', 'bóng', 'foam'],
  ['túi', 'bao'],
];

function tokenizeAccented(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function hasDiacritics(text: string): boolean {
  const nfc = text.toLowerCase().normalize('NFC');
  return deaccent(nfc) !== nfc;
}

/**
 * Detects post-crawl Vietnamese diacritic topic mismatch (e.g. accent-less URL slug
 * "ket-hop-giay-the-thao" matching "hộp giấy" before crawl, but real crawled title
 * "Sự kết hợp quần jean với giày thể thao" has 0 accented overlap with "hộp giấy").
 */
export function isCrawledPageTopicMismatch(input: {
  seedKeyword: string;
  title: string | null;
  h1: string | null;
  headings?: string[];
}): boolean {
  const seed = input.seedKeyword.trim();
  if (!seed || !hasDiacritics(seed)) return false;

  const primaryText = [input.title, input.h1].filter(Boolean).join(' ').trim();
  if (!primaryText || !hasDiacritics(primaryText)) return false;

  const seedTokens = tokenizeAccented(seed).filter(
    (t) => !ACCENTED_STOP_TOKENS.has(t),
  );
  if (seedTokens.length < 2) return false;

  const pageText = [
    input.title,
    input.h1,
    ...(input.headings ?? []).slice(0, 6),
  ]
    .filter(Boolean)
    .join(' ');
  const pageTokenSet = new Set(tokenizeAccented(pageText));
  if (pageTokenSet.size === 0) return false;

  const tokenMatches = (seedTok: string): boolean => {
    if (pageTokenSet.has(seedTok)) return true;
    for (const fam of ACCENTED_SYNONYMS) {
      if (fam.includes(seedTok) && fam.some((s) => pageTokenSet.has(s))) {
        return true;
      }
    }
    return false;
  };

  const headMatched = tokenMatches(seedTokens[0]);
  let matchedCount = 0;
  for (const tok of seedTokens) {
    if (tokenMatches(tok)) matchedCount += 1;
  }

  if (matchedCount === 0) return true;
  if (!headMatched && matchedCount < Math.ceil(seedTokens.length * 0.5)) {
    return true;
  }
  return false;
}

const NEWS_DOMAINS = [
  'vnexpress.net',
  'dantri.com.vn',
  'tuoitre.vn',
  'thanhnien.vn',
  'vietnamnet.vn',
  'cafef.vn',
  'cafebiz.vn',
  'kenh14.vn',
  '24h.com.vn',
  'baochinhphu.vn',
];

const SCHEMA_TO_KIND: Record<string, PageKind> = {
  product: 'product',
  offer: 'product',
  aggregateoffer: 'product',
  collectionpage: 'category',
  itemlist: 'category',
  offerlist: 'category',
  article: 'news_blog',
  blogposting: 'news_blog',
  newsarticle: 'news_blog',
  howto: 'news_blog',
  faqpage: 'news_blog',
  discussionforumposting: 'forum_ugc',
  qapage: 'forum_ugc',
};

function hostMatches(hostname: string, list: string[]): boolean {
  const h = hostname.toLowerCase().replace(/^www\./, '');
  return list.some((d) => h === d || h.endsWith(`.${d}`));
}

function safeUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

export function classifyPageByRules(
  input: PageSignalInput,
): PageClassificationResult {
  const scores: Record<PageKind, number> = {
    product: 0,
    category: 0,
    marketplace: 0,
    news_blog: 0,
    forum_ugc: 0,
    corporate_home: 0,
    irrelevant: 0,
    unknown: 0,
  };
  const signals: string[] = [];
  const add = (kind: PageKind, weight: number, signal: string) => {
    scores[kind] += weight;
    signals.push(signal);
  };

  const parsed = safeUrl(input.url);
  const host = (parsed?.hostname ?? input.domain)
    .toLowerCase()
    .replace(/^www\./, '');
  const path = (parsed?.pathname ?? '/').toLowerCase();
  const isRootPath = path === '/' || path === '';

  const titleNorm = deaccent(input.title ?? '');
  const h1Norm = deaccent(input.h1 ?? '');
  const headingNorm = deaccent(
    [input.title, input.h1, ...input.headings].filter(Boolean).join(' '),
  );
  const fullNorm = deaccent(
    [
      input.title,
      input.metaDescription,
      input.snippet,
      input.h1,
      ...input.headings,
      input.contentExcerpt,
    ]
      .filter(Boolean)
      .join(' '),
  );
  const seedNorm = deaccent(input.seedKeyword);

  // 1. Schema.org JSON-LD signals (highest reliability, page-level)
  for (const rawType of input.schemaTypes) {
    const key = rawType.toLowerCase().replace(/^https?:\/\/schema\.org\//, '');
    const mapped = SCHEMA_TO_KIND[key];
    if (mapped) {
      add(mapped, 4, `schema.org:${rawType}`);
    } else if (
      (key === 'organization' || key === 'localbusiness') &&
      isRootPath
    ) {
      add('corporate_home', 2, `schema.org:${rawType} tại trang chủ`);
    }
  }

  // 2. Per-page URL & host signals (never blindly assign one kind to a whole domain)
  if (hostMatches(host, MARKETPLACE_DOMAINS)) {
    if (
      /\/(blog|tin-tuc|huong-dan|help|support|seller|banhang)\b/.test(path) ||
      /^(help|blog|banhang|seller)\./.test(host)
    ) {
      add('news_blog', 3, `trang bài viết/hỗ trợ trên ${host}`);
    } else {
      add('marketplace', 5, `sàn TMĐT: ${host}`);
    }
  } else if (host.includes('tiktok.com') && /\/shop\b/.test(path)) {
    add('marketplace', 5, 'sàn TMĐT: tiktok.com/shop');
  }

  if (hostMatches(host, FORUM_DOMAINS)) {
    if (host.includes('facebook.com') && /\/groups\//.test(path)) {
      add('forum_ugc', 5, 'nhóm thảo luận Facebook');
    } else if (!host.includes('facebook.com')) {
      add('forum_ugc', 5, `diễn đàn/UGC: ${host}`);
    } else {
      add('forum_ugc', 3, 'mạng xã hội/UGC');
    }
  }
  if (/\/(forum|dien-dan|hoi-dap|threads|questions|community)\b/.test(path)) {
    add('forum_ugc', 4, `URL diễn đàn/hỏi đáp (${path})`);
  }

  if (hostMatches(host, IRRELEVANT_DOMAINS)) {
    add('irrelevant', 5, `domain ngoài phạm vi bán hàng/SEO: ${host}`);
  }
  for (const [pattern, label] of IRRELEVANT_TEXT_PATTERNS) {
    if (pattern.test(fullNorm) && !pattern.test(seedNorm)) {
      add('irrelevant', 4, `nội dung ngoài ngành (${label})`);
    }
  }
  if (
    isCrawledPageTopicMismatch({
      seedKeyword: input.seedKeyword,
      title: input.title,
      h1: input.h1,
      headings: input.headings,
    })
  ) {
    add(
      'irrelevant',
      7,
      'tiêu đề/heading sau khi crawl không khớp chủ đề từ khóa (sai nghĩa/khác dấu tiếng Việt)',
    );
  }

  if (hostMatches(host, NEWS_DOMAINS)) {
    add('news_blog', 4, `báo/tin tức: ${host}`);
  }

  if (/\/(san-pham|product|products|sp|p)\/[^/]+/.test(path)) {
    add('product', 4, 'URL trang sản phẩm');
  }
  if (
    /\/(danh-muc|danh-muc-san-pham|category|categories|collections|bo-suu-tap|shop|cua-hang|c)\b/.test(
      path,
    )
  ) {
    add('category', 4, 'URL trang danh mục/listing');
  }
  if (
    /\/(blog|tin-tuc|bai-viet|kien-thuc|huong-dan|post|posts|news|chia-se|cam-nang|tu-van)\b/.test(
      path,
    )
  ) {
    add('news_blog', 4, 'URL blog/tin tức/hướng dẫn');
  }
  if (
    isRootPath ||
    /^\/(gioi-thieu|about|about-us|lien-he|contact|ve-chung-toi|nha-may)\/?$/.test(
      path,
    )
  ) {
    add(
      'corporate_home',
      3,
      isRootPath ? 'URL trang chủ (/)' : 'URL giới thiệu/liên hệ',
    );
  }

  // 3. Title, H1, headings & content cues
  const hasPriceCue =
    /\b(them vao gio|mua ngay|dat hang|con hang|ma san pham|sku)\b/.test(
      fullNorm,
    ) || /(\d[\d.,]*\s*(d|vnd|dong)\b|₫)/i.test(input.contentExcerpt ?? '');
  if (hasPriceCue) {
    add('product', 2.5, 'có dấu hiệu giá/giỏ hàng/đặt mua');
  }
  if (
    /\b(kich thuoc|quy cach|do day|trong luong|chat lieu|thong so)\b/.test(
      fullNorm,
    ) &&
    /\b(mua|ban|gia|dat|san pham)\b/.test(headingNorm)
  ) {
    add('product', 1.5, 'có thông số quy cách kèm ngữ cảnh bán hàng');
  }

  if (
    /\b(danh muc|cac loai|tong hop|mau\s+\w+\s+dep|ban chay|si le|nhieu kich thuoc|bang gia)\b/.test(
      titleNorm + ' ' + h1Norm,
    )
  ) {
    add('category', 2.5, 'tiêu đề dạng danh mục/bảng giá/tổng hợp sản phẩm');
  }

  if (
    /\b(la gi|cach\s+|huong dan|kinh nghiem|so sanh|uu nhuoc diem|phan biet|luu y|tai sao|nen chon|quy trinh|meo|bi quyet|top\s+\d+)\b/.test(
      titleNorm + ' ' + h1Norm,
    )
  ) {
    add('news_blog', 3, 'tiêu đề dạng hướng dẫn/kiến thức/so sánh');
  }

  if (
    /\b(hoi dap|thao luan|moi nguoi cho hoi|ai biet|review thuc te)\b/.test(
      titleNorm + ' ' + h1Norm,
    )
  ) {
    add('forum_ugc', 2.5, 'tiêu đề dạng hỏi đáp/thảo luận');
  }

  if (
    /\b(cong ty|tnhh|co phan|gioi thieu|nha may san xuat|xuong san xuat|ve chung toi)\b/.test(
      titleNorm + ' ' + h1Norm,
    ) &&
    scores.product < 4 &&
    scores.news_blog < 3
  ) {
    add('corporate_home', 2, 'tiêu đề giới thiệu doanh nghiệp/xưởng sản xuất');
  }

  // Pick winning kind
  const ranked = (Object.entries(scores) as [PageKind, number][])
    .filter(([k]) => k !== 'unknown')
    .sort((a, b) => b[1] - a[1]);

  const [topKind, topScore] = ranked[0];
  const [, secondScore] = ranked[1];

  let kind: PageKind;
  let confidence: number;
  let ambiguous: boolean;

  if (topScore <= 0) {
    kind = 'unknown';
    confidence = 0.25;
    ambiguous = true;
  } else {
    kind = topKind;
    const margin = topScore - secondScore;
    if (topScore >= 4 && margin >= 2) {
      confidence = Math.min(0.95, 0.75 + Math.min(topScore, 8) * 0.025);
      ambiguous = false;
    } else if (topScore >= 3 && margin >= 1.5) {
      confidence = 0.72;
      ambiguous = false;
    } else {
      confidence = Math.max(0.42, Math.min(0.65, 0.45 + margin * 0.1));
      ambiguous = true;
    }
  }

  const kindReason =
    signals.length > 0
      ? `Tín hiệu trang: ${signals.slice(0, 4).join('; ')}`
      : 'Không đủ tín hiệu từ URL, schema hoặc nội dung để xác định loại trang';

  // 4. Separate search intent inference
  const { intent, intentReason } = inferPageIntent({
    kind,
    titleNorm,
    h1Norm,
    fullNorm,
  });

  return {
    kind,
    kindReason,
    intent,
    intentReason,
    confidence: Number(confidence.toFixed(2)),
    method: 'rule',
    signals: [...new Set(signals)],
    ambiguous,
  };
}

function inferPageIntent(ctx: {
  kind: PageKind;
  titleNorm: string;
  h1Norm: string;
  fullNorm: string;
}): { intent: Intent | null; intentReason: string } {
  const head = `${ctx.titleNorm} ${ctx.h1Norm}`.trim();

  if (ctx.kind === 'irrelevant') {
    return {
      intent: null,
      intentReason: 'Trang không liên quan đến nhu cầu nội dung Hupuna',
    };
  }

  const infoMatch = head.match(
    /\b(la gi|cach\s+|huong dan|phan biet|cong dung|tac dung|quy trinh|luu y|kinh nghiem|tai sao|meo)\b/,
  );
  const commMatch = head.match(
    /\b(so sanh|top\s+\d+|tot nhat|nen chon|review|danh gia|bang gia|cac loai|nha cung cap|dia chi mua)\b/,
  );
  const transMatch = head.match(
    /\b(mua|ban|gia re|bao gia|dat in|dat hang|si le|gia si|cung cap|san xuat)\b/,
  );

  if (infoMatch && !transMatch) {
    return {
      intent: 'informational',
      intentReason: `Tiêu đề mang ý định tìm hiểu thông tin ("${infoMatch[0]}")`,
    };
  }
  if (commMatch) {
    return {
      intent: 'commercial',
      intentReason: `Tiêu đề mang ý định so sánh/tham khảo trước mua ("${commMatch[0]}")`,
    };
  }
  if (transMatch) {
    return {
      intent: 'transactional',
      intentReason: `Tiêu đề mang ý định mua/đặt hàng/báo giá ("${transMatch[0]}")`,
    };
  }

  if (ctx.kind === 'product' || ctx.kind === 'marketplace') {
    return {
      intent: 'transactional',
      intentReason: 'Trang bán sản phẩm/sàn TMĐT hướng tới giao dịch mua hàng',
    };
  }
  if (ctx.kind === 'category') {
    return {
      intent: 'commercial',
      intentReason: 'Trang danh mục giúp người dùng duyệt và so sánh lựa chọn',
    };
  }
  if (ctx.kind === 'news_blog' || ctx.kind === 'forum_ugc') {
    return {
      intent: 'informational',
      intentReason: 'Trang bài viết/thảo luận cung cấp thông tin tham khảo',
    };
  }
  if (ctx.kind === 'corporate_home') {
    return {
      intent: 'navigational',
      intentReason: 'Trang chủ/giới thiệu thương hiệu hoặc nhà cung cấp',
    };
  }

  return {
    intent: null,
    intentReason: 'Chưa đủ tín hiệu để xác định ý định tìm kiếm',
  };
}

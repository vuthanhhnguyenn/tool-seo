// Extract, normalize, and deduplicate keyword candidates strictly from traceable sources.
import type {
  CandidateEvidence,
  CandidateMetric,
  CandidateSource,
  Intent,
  PageKind,
} from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';
import {
  detectUnrequestedLocation,
  VN_LOCATION_COMPACT_SET,
  VN_LOCATION_SET,
} from './vn-location';

export type ExtractedCandidate = {
  keyword: string;
  normalizedKey: string;
  variants: string[];
  evidence: CandidateEvidence[];
  metrics: CandidateMetric[];
  intentHint: Intent | null;
};

export type CandidateExtractionInput = {
  seedKeyword: string;
  secondaryKeywords?: string[];
  /** Optional custom competitor brand names from rule config (`phrases.vi.json` -> `competitors`). */
  competitorBrands?: string[];
  paa?: string[];
  related?: string[];
  pages: {
    id: number;
    url: string;
    domain: string;
    title: string | null;
    snippet: string | null;
    h1: string | null;
    position: number | null;
    crawlError: string | null;
    kind: PageKind;
    intent: Intent | null;
    sections: { tag: 'h1' | 'h2' | 'h3'; text: string }[];
  }[];
  domainKeywords?: {
    keyword: string;
    rankGroup: number;
    rankAbsolute: number | null;
    searchVolume: number | null;
    url: string;
    title: string | null;
    provider: 'dataforseo';
    fetchedAt: string;
  }[];
};

const BOILERPLATE_KEYS = new Set([
  'lien he',
  'thong tin lien he',
  'gioi thieu',
  've chung toi',
  'muc luc',
  'binh luan',
  'bai viet lien quan',
  'tin tuc lien quan',
  'san pham lien quan',
  'san pham tuong tu',
  'xem them',
  'trang chu',
  'chinh sach bao mat',
  'chinh sach doi tra',
  'chinh sach giao hang',
  'dieu khoan su dung',
  'ket luan',
  'tong ket',
  'loi ket',
  'tam ket',
  'hoi dap',
  'cau hoi thuong gap',
  'faq',
  'danh muc san pham',
  'tin tuc moi nhat',
  'bai viet moi nhat',
  'chia se bai viet',
  'dang ky nhan tin',
  'ho tro khach hang',
  'cam ket cua chung toi',
  'tai sao chon chung toi',
  'vi sao chon chung toi',
  'gio hang',
  'dang nhap',
  'dang ky',
  'tai khoan',
  'thanh toan',
  'tim kiem',
  'tat ca san pham',
  'xem tat ca',
  'loc san pham',
  'sap xep theo',
  'thong tin cong ty',
  'he thong cua hang',
  'dia chi lien he',
  'theo doi chung toi',
  'chinh sach bao hanh',
  'huong dan mua hang',
  'phuong thuc thanh toan',
  'mo ta',
  'mo ta san pham',
  'thong so ky thuat',
  'thong tin bo sung',
  'chi tiet san pham',
  'thong tin san pham',
  'thong tin chi tiet',
  'danh gia',
  'nhan xet',
  'uu dai',
  'khuyen mai',
  'tu van',
  'bao hanh',
  'van chuyen',
  'giao hang',
  'dat hang',
  'thuong duoc mua cung',
]);

/** Patterns for e-commerce/auth/cart/modal/footer UI chrome that are never SEO keywords. */
const UI_BOILERPLATE_RE =
  /\b(?:dang nhap|dang ky|dang xuat|tai khoan|mat khau|khoi phuc mat khau|quen mat khau|tao tai khoan|thong tin tai khoan|gio hang|thanh toan|tong tien|don hang cua|kiem tra don hang|tra cuu don hang|san pham da xem|san pham ban chay|san pham noi bat|san pham moi|san pham khac|san pham cung loai|co the ban quan tam|co the ban thich|bai viet noi bat|bai viet moi|bai viet cung chuyen muc|tin tuc moi|danh gia san pham|nhan xet khach hang|viet danh gia|binh luan|de lai binh luan|gui binh luan|tra loi binh luan|chinh sach|dieu khoan|ho tro truc tuyen|tu van truc tuyen|chat voi chung toi|nhan tin khuyen mai|dang ky nhan|ket noi voi chung toi|mang xa hoi|ban do chi duong|he thong chi nhanh|he thong showroom|gio lam viec|thoi gian lam viec|thong tin chuyen khoan|cam ket cua|ly do nen chon|tai sao nen chon|khach hang noi gi|doi tac cua chung toi|login|sign in|sign up|forgot password|reset password|my account|shopping cart|checkout|related posts|related products|leave a reply|leave a comment)\b/;

/** Stopwords and overly generic commercial modifiers ignored when building core topic tokens from seed. */
const TOPIC_IGNORED_TOKENS = new Set([
  'va',
  'cua',
  'cho',
  'voi',
  'tai',
  'la',
  'gi',
  'cac',
  'nhung',
  'mot',
  'trong',
  'tren',
  'duoi',
  'tu',
  'den',
  'khi',
  'de',
  'bi',
  'duoc',
  'co',
  'khong',
  'nhu',
  'nay',
  'do',
  'theo',
  'gia',
  're',
  'mua',
  'ban',
  'hang',
  'si',
  'le',
  'cao',
  'cap',
  'tot',
  'nhat',
  'dep',
  'nho',
  'lon',
  'o',
  'dau',
  'cach',
  'chon',
  'dung',
  'lam',
  'nhieu',
  'top',
  'loai',
  'uy',
  'tin',
  'chat',
  'luong',
  'tphcm',
  'hcm',
  'ha',
  'noi',
  'sai',
  'gon',
  'viet',
  'nam',
]);

/** Tight packaging-domain synonym groups so closely related terms (e.g. hộp <-> thùng) pass the topic gate. */
const PACKAGING_TOPIC_SYNONYMS: readonly (readonly string[])[] = [
  ['hop', 'thung', 'carton', 'box', 'bia'],
  ['keo', 'dinh', 'tape'],
  ['pe', 'chit', 'mang'],
  ['xop', 'foam', 'bong'],
  ['tui', 'nilon', 'zip', 'kraft'],
];

const SCRAPED_PAGE_SOURCES = new Set<CandidateSource>([
  'page_title',
  'serp_title',
  'page_h1',
  'page_h2',
  'page_h3',
]);

/** Own domain + social/video/marketplace platforms excluded from competitor candidate extraction. */
const EXCLUDED_CANDIDATE_DOMAINS = new Set([
  'hupuna.com',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'facebook.com',
  'm.facebook.com',
  'instagram.com',
  'shopee.vn',
  'lazada.vn',
  'tiki.vn',
  'sendo.vn',
  'chotot.com',
  'amazon.com',
  'alibaba.com',
  '1688.com',
  'wikipedia.org',
  'vi.wikipedia.org',
  'en.wikipedia.org',
]);

function isExcludedCandidateDomain(domain: string | null | undefined): boolean {
  if (!domain) return false;
  const clean = domain.toLowerCase().replace(/^www\./, '');
  if (EXCLUDED_CANDIDATE_DOMAINS.has(clean)) return true;
  for (const blocked of EXCLUDED_CANDIDATE_DOMAINS) {
    if (clean.endsWith(`.${blocked}`)) return true;
  }
  return false;
}

/** Generic packaging base nouns/materials that appear on almost every packaging competitor page. */
const GENERIC_PACKAGING_BASE = new Set([
  'hop',
  'thung',
  'carton',
  'giay',
  'box',
  'bia',
  'tui',
  'mang',
  'bang',
  'keo',
  'dinh',
  'xop',
  'foam',
  'bao',
  'bi',
  'dong',
  'goi',
  'in',
  'an',
  'san',
  'xuat',
  'nhua',
  'cuon',
  'lop',
  'song',
]);

/** Soft action/speed words that can appear on unrelated box types (e.g. "nắp mở", "giao nhanh") and shouldn't override a conflicting subtype alone. */
const SOFT_QUALIFIER_TOKENS = new Set(['mo', 'nhanh', 'de', 'tien', 'chong']);

/** Domain qualifier alias groups so closely related packaging features pass the qualifier gate. */
const QUALIFIER_PHRASE_FAMILIES: readonly {
  triggers: readonly string[];
  aliases: readonly string[];
}[] = [
  {
    triggers: ['xe', 'xe mo', 'tear strip', 'day keo', 'rang cua'],
    aliases: [
      'xe mo',
      'duong xe',
      'de xe',
      'xe ranh',
      'rang cua',
      'day keo',
      'tear strip',
      'khong can bang keo',
      'khong can dao',
    ],
  },
  {
    triggers: ['nap doi'],
    aliases: ['nap doi', 'a1', 'rsc', '4 canh'],
  },
  {
    triggers: ['nap gai', 'nap cai'],
    aliases: ['nap gai', 'nap cai', 'nap gap'],
  },
  {
    triggers: ['tru tron', 'ong tron'],
    aliases: ['tru tron', 'hinh tru', 'ong tron', 'ong giay'],
  },
  {
    triggers: ['chong soc'],
    aliases: ['chong soc', 'xop hoi', 'xop no', 'bong khi', 'tui khi'],
  },
];

/** Mutually exclusive box subtypes; pages/headings naming a different subtype without the seed's strong qualifier are off-topic. */
const CONFLICTING_BOX_SUBTYPES: readonly string[] = [
  'nap roi',
  'am duong',
  'nap gai',
  'nap cai',
  'nap truot',
  'nam cham',
  'nap doi',
  'tru tron',
  'ong tron',
  'nap mo',
  'hop cung',
  'hop giay cung',
];

const NON_KEYWORD_H2H3_RE =
  /^(?:co the|co nhan|co ho tro|co giao|ban co|shop co|xuong co|phan biet voi|so sanh voi|khac biet voi|ket hop voi)\b|\b(?:co san|duoc)\s+khong$/;

const SKU_CODE_RE = /\b[A-Z]{2,4}[-_]?\d{2,6}\b/;

const ALL_CAPS_SAFE_WORDS = new Set([
  'CARTON',
  'SHOPEE',
  'LAZADA',
  'TIKTOK',
  'ONLINE',
  'DUPLEX',
  'COUCHE',
  'OFFSET',
  'CUSTOM',
  'EXPORT',
  'SHRINK',
  'BUBBLE',
  'STRETCH',
  'PREMIUM',
  'PACKAGING',
  'LOGISTICS',
]);

const LEADING_BARE_SECTION_RE =
  /^\d{1,2}\s+(?=(?:thông\s+tin|thong\s+tin|giới\s+thiệu|gioi\s+thieu|cấu\s+tạo|cau\s+tao|ưu\s+điểm|uu\s+diem|nhược\s+điểm|nhuoc\s+diem|ứng\s+dụng|ung\s+dung|kích\s+thước|kich\s+thuoc|phân\s+loại|phan\s+loai|báo\s+giá|bao\s+gia|bảng\s+giá|bang\s+gia|lưu\s+ý|luu\s+y|hướng\s+dẫn|huong\s+dan|quy\s+trình|quy\s+trinh)\b)/i;

type SeedQualifierProfile = {
  /** Non-generic, non-stopword qualifier tokens from seed (deaccented). */
  allQualifiers: Set<string>;
  /** Strong distinctive qualifiers (excluding soft words like "mở"/"nhanh") + exact phrase aliases. */
  strongTokens: Set<string>;
  phraseAliases: string[];
  /** Seed accented tokens for homograph checks (e.g. "xé" != "xe", "mở" != "mô"). */
  seedAccented: Set<string>;
  /** Box subtypes explicitly present in the seed (allowed). */
  allowedSubtypes: Set<string>;
};

function buildSeedQualifierProfile(
  seedRaw: string,
  secondaryKeywords: string[],
): SeedQualifierProfile {
  const combinedRaw = [seedRaw, ...secondaryKeywords].filter(Boolean).join(' ');
  const seedKey = normalizeCandidateKey(combinedRaw);
  const paddedSeed = ` ${seedKey} `;
  const seedAccented = new Set(
    combinedRaw
      .toLowerCase()
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );

  const tokens = seedKey.split(' ').filter((t) => t.length >= 2);
  const allQualifiers = new Set(
    tokens.filter(
      (t) => !TOPIC_IGNORED_TOKENS.has(t) && !GENERIC_PACKAGING_BASE.has(t),
    ),
  );
  const strongTokens = new Set(
    [...allQualifiers].filter((t) => !SOFT_QUALIFIER_TOKENS.has(t)),
  );
  const phraseAliases: string[] = [];
  for (const fam of QUALIFIER_PHRASE_FAMILIES) {
    if (fam.triggers.some((tr) => paddedSeed.includes(` ${tr} `))) {
      for (const alias of fam.aliases) {
        if (!phraseAliases.includes(alias)) phraseAliases.push(alias);
      }
    }
  }
  const allowedSubtypes = new Set(
    CONFLICTING_BOX_SUBTYPES.filter((sub) => paddedSeed.includes(` ${sub} `)),
  );
  return {
    allQualifiers,
    strongTokens,
    phraseAliases,
    seedAccented,
    allowedSubtypes,
  };
}

const OFF_TOPIC_RELATED_RE =
  /\b(?:hop so|hop xich|hop am|hop xoi|calo|xe may|xe vespa|xe ab|xe hoi|xe hop|mo hinh|o to|cop xe|trong xe|ap xe|bphone|iphone|samsung|review dien thoai)\b/;

function accentedWordsOf(raw: string): Set<string> {
  return new Set(
    raw
      .toLowerCase()
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim()
      .split(/\s+/)
      .filter((t) => t.length >= 2),
  );
}

function tokenMatchesWithoutHomograph(
  token: string,
  textKey: string,
  rawAccented: string,
  seedAccented: Set<string>,
): boolean {
  const paddedKey = ` ${textKey} `;
  if (!paddedKey.includes(` ${token} `)) return false;

  // When both seed and candidate have Vietnamese diacritics, verify exact accented token
  // for tone-sensitive packaging words so "xế hộp", "xe mô hình", "hợp đồng", "giày" never collide.
  const lowerAcc = rawAccented.toLowerCase().normalize('NFC');
  if (deaccent(lowerAcc) === lowerAcc) return true; // unaccented input -> allow deaccented match

  const expectedAccented = [...seedAccented].filter(
    (s) => deaccent(s) === token && s !== token,
  );
  if (expectedAccented.length === 0) return true;

  const candidateWords = accentedWordsOf(rawAccented);
  return expectedAccented.some((acc) => candidateWords.has(acc));
}

function hasStrongQualifierMatch(
  rawText: string,
  key: string,
  profile: SeedQualifierProfile,
): boolean {
  const paddedKey = ` ${key} `;
  for (const alias of profile.phraseAliases) {
    if (!paddedKey.includes(` ${alias} `)) continue;
    const aliasTokens = alias.split(' ').filter(Boolean);
    const allClean = aliasTokens.every((tok) =>
      tokenMatchesWithoutHomograph(tok, key, rawText, profile.seedAccented),
    );
    if (allClean) return true;
  }
  for (const tok of profile.strongTokens) {
    if (tokenMatchesWithoutHomograph(tok, key, rawText, profile.seedAccented)) {
      return true;
    }
  }
  return false;
}

function hasAnyQualifierMatch(
  rawText: string,
  key: string,
  profile: SeedQualifierProfile,
): boolean {
  if (hasStrongQualifierMatch(rawText, key, profile)) return true;
  for (const tok of profile.allQualifiers) {
    if (tokenMatchesWithoutHomograph(tok, key, rawText, profile.seedAccented)) {
      return true;
    }
  }
  return false;
}

function hasConflictingBoxSubtype(
  rawText: string,
  key: string,
  profile: SeedQualifierProfile,
): boolean {
  if (profile.allQualifiers.size === 0) return false;
  if (hasStrongQualifierMatch(rawText, key, profile)) return false;
  const paddedKey = ` ${key} `;
  for (const sub of CONFLICTING_BOX_SUBTYPES) {
    if (profile.allowedSubtypes.has(sub)) continue;
    if (paddedKey.includes(` ${sub} `)) return true;
  }
  return false;
}

/**
 * Returns the conflicting packaging subtype name (e.g. "nap roi", "am duong") when a keyword
 * targets a different box subtype than the seed without mentioning the seed's core qualifier.
 */
export function detectConflictingBoxSubtype(
  keyword: string,
  seedKeyword: string,
  secondaryKeywords: string[] = [],
): string | null {
  const seedKey = normalizeCandidateKey(seedKeyword);
  if (!seedKey) return null;
  const profile = buildSeedQualifierProfile(seedKeyword, secondaryKeywords);
  if (profile.allQualifiers.size === 0) return null;
  const cleaned = cleanCandidatePhrase(keyword, false);
  const key = normalizeCandidateKey(cleaned);
  if (!key) return null;
  if (hasStrongQualifierMatch(cleaned, key, profile)) return null;
  const paddedKey = ` ${key} `;
  for (const sub of CONFLICTING_BOX_SUBTYPES) {
    if (profile.allowedSubtypes.has(sub)) continue;
    if (paddedKey.includes(` ${sub} `)) return sub;
  }
  return null;
}

function isRelatedPhraseTopical(
  cleaned: string,
  key: string,
  seedKey: string,
  topicTokens: Set<string>,
  qualifierProfile: SeedQualifierProfile | null,
): boolean {
  if (!key || cleaned.includes(',')) return false;

  // Require at least 2 real alphabetic words (length >= 2) to reject gibberish like "0 mở", "2 hộp", "a hộp", "mở 4 +"
  const alphaWords = key.split(' ').filter((w) => /^[a-z]{2,}$/.test(w));
  if (alphaWords.length < 2) return false;

  // Reject clear non-packaging Vietnamese homograph collisions unless explicitly in seed
  if (OFF_TOPIC_RELATED_RE.test(key) && !OFF_TOPIC_RELATED_RE.test(seedKey)) {
    return false;
  }

  if (!seedKey) return true;

  // If seed starts with a packaging base family (e.g. hộp/thùng/carton, túi, màng, băng),
  // require the related phrase to include that same packaging family (accent-checked).
  const seedWords = seedKey.split(' ').filter((w) => w.length >= 2);
  const seedHead = seedWords[0];
  if (seedHead && GENERIC_PACKAGING_BASE.has(seedHead)) {
    const headFamily = PACKAGING_TOPIC_SYNONYMS.find((g) =>
      g.includes(seedHead),
    ) ?? [seedHead];
    const hasHead = headFamily.some((tok) =>
      qualifierProfile
        ? tokenMatchesWithoutHomograph(
            tok,
            key,
            cleaned,
            qualifierProfile.seedAccented,
          )
        : ` ${key} `.includes(` ${tok} `),
    );
    if (!hasHead) return false;
  }

  if (
    qualifierProfile &&
    hasConflictingBoxSubtype(cleaned, key, qualifierProfile)
  ) {
    return false;
  }

  // When seed has strong qualifiers or aliases (e.g. "xé" in "hộp xé mở nhanh"),
  // require a strong qualifier/alias match (accent-checked so "xe máy"/"xôi xéo" never pass)
  if (
    qualifierProfile &&
    (qualifierProfile.strongTokens.size > 0 ||
      qualifierProfile.phraseAliases.length > 0)
  ) {
    return hasStrongQualifierMatch(cleaned, key, qualifierProfile);
  }

  // When seed only has soft/generic tokens (e.g. "hộp carton"), require at least 2 core seed/topic tokens
  const coreSeedTokens = seedWords.filter((t) => !TOPIC_IGNORED_TOKENS.has(t));
  if (coreSeedTokens.length >= 2) {
    let matchedCore = 0;
    for (const tok of coreSeedTokens) {
      const fam = PACKAGING_TOPIC_SYNONYMS.find((g) => g.includes(tok)) ?? [
        tok,
      ];
      if (
        fam.some((t) =>
          qualifierProfile
            ? tokenMatchesWithoutHomograph(
                t,
                key,
                cleaned,
                qualifierProfile.seedAccented,
              )
            : ` ${key} `.includes(` ${t} `),
        )
      ) {
        matchedCore += 1;
      }
    }
    return matchedCore >= Math.min(2, coreSeedTokens.length);
  }

  return (
    topicTokens.size === 0 || key.split(' ').some((t) => topicTokens.has(t))
  );
}

function isPageTopicalForSeed(
  page: { title: string | null; h1: string | null },
  profile: SeedQualifierProfile,
): boolean {
  if (profile.allQualifiers.size === 0) return true;
  const rawHeader = [page.title, page.h1].filter(Boolean).join(' ').trim();
  if (!rawHeader) return false;
  const headerKey = normalizeCandidateKey(rawHeader);
  if (!headerKey) return false;
  if (hasConflictingBoxSubtype(rawHeader, headerKey, profile)) return false;
  // When strong qualifiers exist (e.g. "xé" in "hộp xé mở nhanh"), require a strong qualifier or alias on the page
  if (profile.strongTokens.size > 0 || profile.phraseAliases.length > 0) {
    return hasStrongQualifierMatch(rawHeader, headerKey, profile);
  }
  return hasAnyQualifierMatch(rawHeader, headerKey, profile);
}

const QUALIFIER_SUGGEST_EXPANSIONS: readonly {
  triggers: readonly string[];
  queries: readonly string[];
}[] = [
  {
    triggers: ['xe mo', 'xe', 'day keo', 'rang cua', 'tear strip'],
    queries: [
      'hộp carton xé mở',
      'hộp carton dây kéo',
      'hộp giấy đường xé răng cưa',
      'hộp carton không cần băng keo',
    ],
  },
  {
    triggers: ['nap doi'],
    queries: ['hộp carton nắp đối', 'thùng carton nắp đối'],
  },
  {
    triggers: ['nap gai', 'nap cai'],
    queries: ['hộp carton nắp gài', 'hộp giấy nắp gài'],
  },
  {
    triggers: ['tru tron', 'ong tron'],
    queries: ['hộp giấy trụ tròn', 'ống giấy trụ tròn'],
  },
  {
    triggers: ['chong soc'],
    queries: ['túi chống sốc', 'xốp hơi chống sốc'],
  },
];

/**
 * Build up to 4 concise, free Google/DDG Suggest seed queries from the focus keyword
 * (plus packaging feature synonyms so niche Vietnamese terms still discover rich real queries).
 */
export function buildFreeSuggestQueries(
  seedKeyword: string,
  extraPhrases: string[] = [],
): string[] {
  const cleanSeed = seedKeyword.trim();
  if (!cleanSeed) return [];
  const seedKey = normalizeCandidateKey(cleanSeed);
  const paddedSeed = ` ${seedKey} `;
  const out: string[] = [cleanSeed];
  const seen = new Set<string>([seedKey]);

  const pushIfNew = (q: string) => {
    const trimmed = q.trim();
    const k = normalizeCandidateKey(trimmed);
    if (!k || seen.has(k) || out.length >= 5) return;
    seen.add(k);
    out.push(trimmed);
  };

  for (const exp of QUALIFIER_SUGGEST_EXPANSIONS) {
    if (exp.triggers.some((tr) => paddedSeed.includes(` ${tr} `))) {
      for (const q of exp.queries) pushIfNew(q);
    }
  }

  // Also expand with up to 2 short on-topic competitor titles already discovered on pages
  for (const phrase of extraPhrases) {
    const cleaned = cleanCandidatePhrase(phrase, true);
    const k = normalizeCandidateKey(cleaned);
    const words = k.split(' ').filter(Boolean);
    if (words.length >= 2 && words.length <= 6) {
      pushIfNew(cleaned);
    }
  }

  // Fallback modifier for multi-word seeds when no special synonym family matched
  if (out.length < 3) {
    pushIfNew(`${cleanSeed} giá`);
    pushIfNew(`mua ${cleanSeed}`);
  }

  return out;
}

function buildTopicTokens(
  seedKey: string,
  secondaryKeywords: string[],
): Set<string> {
  const rawKeys = [
    seedKey,
    ...secondaryKeywords.map((k) => normalizeCandidateKey(k)),
  ].filter(Boolean);
  const allTokens = rawKeys
    .flatMap((k) => k.split(' '))
    .filter((t) => t.length >= 2);
  const core = new Set(allTokens.filter((t) => !TOPIC_IGNORED_TOKENS.has(t)));
  const tokens = core.size > 0 ? core : new Set(allTokens);

  for (const group of PACKAGING_TOPIC_SYNONYMS) {
    if (group.some((t) => tokens.has(t))) {
      for (const synonym of group) tokens.add(synonym);
    }
  }
  return tokens;
}

const LEADING_INDEX =
  /^(?:(?:buoc|phan|muc|chuong)\s+)?\d+(?:\.\d+)*\s*[.):\-–—]\s*/i;

const TRAILING_BRAND_SEP = /\s+[|\-–—:]\s+[^|\-–—:]{2,80}$/;

const DOMAIN_IN_TEXT_RE =
  /(?:https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com\.vn|net\.vn|org\.vn|vn|com|net|org|co|io|shop|store|info)\b)/i;

const LEGAL_ENTITY_RE =
  /\b(?:tnhh|mtv|ctcp|cty|co phan|sxtm|tmdv|dvtm|sx tm|tm dv|xnk|jsc|ltd|co ltd|corp|corporation|inc|llc|holdings)\b/;

const COMPANY_PREFIX_RE =
  /^(?:cong ty|xuong|bao bi|nha may|co so|doanh nghiep|thuong hieu|cua hang|shop)\b/;

const CAMEL_CASE_BRAND_RE = /\b[A-ZĐ][a-zà-ỹ]{1,}[A-Z][a-zA-Z0-9]*\b/;

/** Platforms/own-brand domains that must never be treated as competitor brand filters. */
const EXCLUDED_BRAND_DOMAINS = new Set([
  'hupuna',
  'shopee',
  'lazada',
  'tiki',
  'sendo',
  'tiktok',
  'facebook',
  'youtube',
  'google',
  'zalo',
  'instagram',
  'wikipedia',
  'vnexpress',
  'dantri',
  'tuoitre',
  'thanhnien',
  'cafef',
  '24h',
  'tinhte',
  'topcv',
  'vieclam24h',
  'chotot',
  'websosanh',
  'thegioididong',
  'dienmayxanh',
]);

/** Generic packaging/SEO words stripped from competitor domains so generic domains don't cause false positives. */
const GENERIC_DOMAIN_PARTS = [
  'congty',
  'xuongin',
  'baobigiay',
  'baobicarton',
  'baobi',
  'thunggiay',
  'thungcarton',
  'hopcarton',
  'hopgiay',
  'carton',
  'mangpe',
  'bangkeo',
  'bangdinh',
  'donggoi',
  'vattu',
  'giare',
  'sile',
  'vietnam',
  'tphcm',
  'saigon',
  'hanoi',
  'packaging',
  'printing',
  'official',
  'online',
  'plastic',
  'xuong',
  'paper',
  'print',
  'store',
  'group',
  'pack',
  'shop',
  'corp',
  'cty',
  'hcm',
  'box',
  'jsc',
  'hn',
  'vn',
];

const GENERIC_SINGLE_WORDS = new Set([
  'hop',
  'thung',
  'giay',
  'carton',
  'bao',
  'bi',
  'mang',
  'bang',
  'keo',
  'dinh',
  'dong',
  'goi',
  'hang',
  'gia',
  're',
  'si',
  'le',
  'in',
  'an',
  'san',
  'xuat',
  'xuong',
  'cong',
  'ty',
  'mua',
  'ban',
  'ship',
  'cod',
  'size',
  'nho',
  'lon',
  'dep',
  'cao',
  'cap',
  'viet',
  'nam',
  'pack',
  'box',
  'shop',
  'store',
  'online',
  'nhua',
  'xop',
  'tui',
  'cuon',
  'lop',
  'song',
]);

const VN_LOCATION_KEYS = VN_LOCATION_SET;
const VN_LOCATION_COMPACT = VN_LOCATION_COMPACT_SET;

/** Derive compact competitor brand slugs from crawled page domains (excluding generic packaging words & own brand). */
export function extractDomainBrandSlugs(
  domains: string[],
  seedNormalized: string,
): Set<string> {
  const slugs = new Set<string>();
  const seedCompact = seedNormalized.replace(/\s+/g, '');

  for (const rawDomain of domains) {
    if (!rawDomain) continue;
    const host = rawDomain
      .toLowerCase()
      .replace(/^www\./, '')
      .replace(
        /\.(?:com\.vn|net\.vn|org\.vn|edu\.vn|gov\.vn|vn|com|net|org|co|io|info|store|shop|biz)$/,
        '',
      );
    const label = host.split('.').pop() ?? '';
    const compact = label.replace(/[^a-z0-9]/g, '');
    if (compact.length < 4) continue;
    if (EXCLUDED_BRAND_DOMAINS.has(compact)) continue;

    let core = compact;
    for (const part of GENERIC_DOMAIN_PARTS) {
      if (core.startsWith(part) && core.length - part.length >= 4) {
        core = core.slice(part.length);
      }
      if (core.endsWith(part) && core.length - part.length >= 4) {
        core = core.slice(0, -part.length);
      }
    }

    // Check if the full domain was purely generic packaging words (e.g. hopcartongiare.vn)
    let residual = compact;
    for (const part of GENERIC_DOMAIN_PARTS) {
      residual = residual.split(part).join('');
    }
    if (residual.length < 3) continue;
    if (VN_LOCATION_COMPACT.has(residual)) continue;

    for (const candidate of [compact, core]) {
      if (
        candidate.length >= 4 &&
        !GENERIC_SINGLE_WORDS.has(candidate) &&
        !EXCLUDED_BRAND_DOMAINS.has(candidate) &&
        !VN_LOCATION_COMPACT.has(candidate) &&
        !(seedCompact && seedCompact.includes(candidate))
      ) {
        slugs.add(candidate);
      }
    }
  }
  return slugs;
}

/** Detect supplier/company/address roundup listicle pages (e.g. "Top 10 công ty hộp carton uy tín"). */
export function isSupplierRoundupPage(
  title: string | null,
  h1: string | null,
): boolean {
  const combined = deaccent(`${title ?? ''} ${h1 ?? ''}`);
  const hasTopOrCount =
    /\b(?:top\s*\d+|danh sach|\d+\s*(?:dia chi|cong ty|don vi|xuong|nha cung cap|thuong hieu|cua hang|shop|noi ban|cho ban|co so|doanh nghiep))\b/.test(
      combined,
    );
  const hasSupplierNoun =
    /\b(?:dia chi|cong ty|don vi|xuong|nha cung cap|thuong hieu|cua hang|shop|noi ban|cho ban|co so|doanh nghiep)\b/.test(
      combined,
    );
  return hasTopOrCount && hasSupplierNoun;
}

function isCapitalizedWord(word: string): boolean {
  const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  if (!clean) return false;
  // All-caps acronyms like PE, COD, CNC, HCM, VAT are technical/location acronyms, not proper brand names
  if (clean.length <= 5 && clean === clean.toUpperCase()) return false;
  return (
    clean[0] === clean[0].toUpperCase() &&
    clean[0] !== clean[0].toLowerCase() &&
    clean.slice(1) !== clean.slice(1).toUpperCase()
  );
}

function isLowercaseWord(word: string): boolean {
  const clean = word.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  return clean.length > 0 && clean === clean.toLowerCase();
}

function hasTrailingProperBrand(cleaned: string, key: string): boolean {
  if (!COMPANY_PREFIX_RE.test(key)) return false;
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 3) return false;
  // Skip all-Title-Case phrases (e.g. "Xưởng In Hộp Carton Giá Sỉ")
  if (!words.some(isLowercaseWord)) return false;

  // Collect trailing capitalized words (ignoring the very first word)
  const tail: string[] = [];
  for (let i = words.length - 1; i >= 1; i--) {
    if (isCapitalizedWord(words[i])) {
      tail.unshift(words[i]);
    } else {
      break;
    }
  }
  if (tail.length === 0) return false;
  const tailKey = normalizeCandidateKey(tail.join(' '));
  if (!tailKey || VN_LOCATION_KEYS.has(tailKey)) return false;
  // Require at least 2 capitalized proper words (e.g. "Tiến Phát", "Thành Tâm") or 1 non-generic word
  const tailTokens = tailKey.split(' ').filter(Boolean);
  if (tailTokens.length >= 2) return true;
  return (
    tailTokens.length === 1 &&
    tailTokens[0].length >= 4 &&
    !GENERIC_SINGLE_WORDS.has(tailTokens[0])
  );
}

/**
 * Returns true if a phrase is likely a third-party company/brand name rather than a generic SEO keyword.
 * Never rejects phrases explicitly present in the seed keyword.
 */
export function isThirdPartyBrandPhrase(
  cleaned: string,
  key: string,
  brandSlugs: Set<string>,
  configuredBrandKeys: string[],
  seedKey: string,
): boolean {
  if (!key) return false;
  if (seedKey && (key === seedKey || seedKey.includes(key))) return false;

  // 1. Contains domain / URL (e.g. vietbox.vn, baobithanhtam.com)
  if (DOMAIN_IN_TEXT_RE.test(cleaned)) return true;

  // 2. Contains Vietnamese/international legal entity marker (TNHH, Cổ phần, CTCP, JSC, Ltd, SX TM...)
  if (LEGAL_ENTITY_RE.test(key) && !LEGAL_ENTITY_RE.test(seedKey)) return true;

  // 3. Matches custom competitor names configured in `/rules` (`phrases.vi.json` -> `competitors`)
  const paddedKey = ` ${key} `;
  const paddedSeed = ` ${seedKey} `;
  for (const brandKey of configuredBrandKeys) {
    if (
      brandKey.length >= 3 &&
      paddedKey.includes(` ${brandKey} `) &&
      !paddedSeed.includes(` ${brandKey} `)
    ) {
      return true;
    }
  }

  // 4. Token-aligned 1/2/3-gram compact match against crawled competitor domain slugs
  if (brandSlugs.size > 0) {
    const tokens = key.split(' ').filter(Boolean);
    for (let i = 0; i < tokens.length; i++) {
      let compact = '';
      for (let len = 1; len <= 3 && i + len <= tokens.length; len++) {
        compact += tokens[i + len - 1];
        if (brandSlugs.has(compact)) return true;
      }
    }
  }

  // 5. CamelCase brand token (e.g. LefoBox, VietBox, EcoPack) not present in seed
  const camelMatch = cleaned.match(CAMEL_CASE_BRAND_RE);
  if (camelMatch) {
    const camelKey = normalizeCandidateKey(camelMatch[0]);
    if (camelKey && !paddedSeed.includes(` ${camelKey} `)) {
      return true;
    }
  }

  // 6. Mixed-case company/supplier phrase ending in a non-location proper name (e.g. "Công ty bao bì giấy Tiến Phát")
  if (hasTrailingProperBrand(cleaned, key)) return true;

  // 7. Product SKU codes (e.g. HS123, HC0043) or unknown ALL-CAPS brand token inside a mixed-case title (e.g. RECOLOR)
  if (SKU_CODE_RE.test(cleaned) && !SKU_CODE_RE.test(seedKey.toUpperCase())) {
    return true;
  }
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.some(isLowercaseWord)) {
    for (const w of words) {
      const bare = w.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
      if (
        bare.length >= 6 &&
        /^[A-Z]+$/.test(bare) &&
        !ALL_CAPS_SAFE_WORDS.has(bare) &&
        !paddedSeed.includes(` ${bare.toLowerCase()} `)
      ) {
        return true;
      }
    }
  }

  return false;
}

/** Strip numbering, brand suffixes (for titles), and collapse whitespace. */
export function cleanCandidatePhrase(
  raw: string,
  stripBrandSuffix = false,
): string {
  let text = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  text = text.replace(LEADING_INDEX, '').trim();
  text = text.replace(LEADING_BARE_SECTION_RE, '').trim();
  if (stripBrandSuffix) {
    const stripped = text.replace(TRAILING_BRAND_SEP, '').trim();
    if (stripped.length >= 6) text = stripped;
  }
  text = text
    .replace(/^[•·▪►\-–—*]+\s*/, '')
    .replace(/[?!.,;:]+$/, '')
    .trim();
  return text;
}

/** Accent-insensitive, punctuation-free key used to merge near-duplicates. */
export function normalizeCandidateKey(raw: string): string {
  return deaccent(cleanCandidatePhrase(raw))
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Menus, forms and "related" blocks: headings that say nothing about the subject of the page. */
export const isPageChrome = (key: string): boolean =>
  BOILERPLATE_KEYS.has(key) || UI_BOILERPLATE_RE.test(key);

function isUsablePhrase(
  text: string,
  key: string,
  allowSingleWord = false,
  skipBoilerplateFilter = false,
  allowExtendedLongTail = false,
): boolean {
  if (!key || key.length < 4) return false;
  if (!skipBoilerplateFilter && isPageChrome(key)) return false;
  const words = key.split(' ').filter(Boolean);
  if (!allowSingleWord && words.length < 2) return false;
  const maxWords = allowExtendedLongTail ? 14 : 10;
  const maxChars = allowExtendedLongTail ? 95 : 75;
  if (words.length > maxWords || text.length > maxChars) return false;
  if (/^\d+$/.test(key)) return false;
  return true;
}

function inferKeywordIntent(
  key: string,
  pageIntents: (Intent | null)[],
): Intent | null {
  if (
    /\b(la gi|cach |huong dan|phan biet|cong dung|tac dung|quy trinh|luu y|kinh nghiem|tai sao|meo)\b/.test(
      key,
    )
  ) {
    return 'informational';
  }
  if (
    /\b(so sanh|top \d+|tot nhat|nen chon|review|danh gia|bang gia|cac loai|nha cung cap|dia chi mua|o dau)\b/.test(
      key,
    )
  ) {
    return 'commercial';
  }
  if (
    /\b(mua|ban|gia re|bao gia|dat in|dat hang|si le|gia si|san xuat|xuong|cung cap)\b/.test(
      key,
    )
  ) {
    return 'transactional';
  }

  const counts = new Map<Intent, number>();
  for (const intent of pageIntents) {
    if (!intent) continue;
    counts.set(intent, (counts.get(intent) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best ? best[0] : null;
}

function splitSegments(text: string): string[] {
  return text
    .split(/\s*[|–—]\s*|\s+-\s+|\s*;\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function hasVietnameseAccents(text: string): boolean {
  return deaccent(text) !== text.toLowerCase();
}

function pickCanonical(variants: string[], preferred?: string): string {
  if (preferred) return preferred;
  return [...variants].sort((a, b) => {
    const accDiff =
      Number(hasVietnameseAccents(b)) - Number(hasVietnameseAccents(a));
    if (accDiff !== 0) return accDiff;
    return a.length - b.length;
  })[0];
}

const MAX_CANDIDATES = 48;

export function extractKeywordCandidates(
  input: CandidateExtractionInput,
): ExtractedCandidate[] {
  type Bucket = {
    preferred?: string;
    variants: Set<string>;
    evidence: Omit<CandidateEvidence, 'id'>[];
    evidenceKeys: Set<string>;
    metrics: CandidateMetric[];
    metricKeys: Set<string>;
    pageIntents: (Intent | null)[];
    priorityBoost: number;
  };

  const buckets = new Map<string, Bucket>();
  const seedKey = normalizeCandidateKey(input.seedKeyword);
  const seedTokens = new Set(
    seedKey
      .split(' ')
      .filter((t) => t.length >= 2 && !GENERIC_SINGLE_WORDS.has(t)),
  );
  const allSeedTokens = new Set(
    seedKey.split(' ').filter((t) => t.length >= 2),
  );
  const topicTokens = seedKey
    ? buildTopicTokens(seedKey, input.secondaryKeywords ?? [])
    : new Set<string>();
  const qualifierProfile = seedKey
    ? buildSeedQualifierProfile(
        input.seedKeyword,
        input.secondaryKeywords ?? [],
      )
    : null;
  const brandSlugs = extractDomainBrandSlugs(
    input.pages.map((p) => p.domain),
    seedKey,
  );
  const configuredBrandKeys = (input.competitorBrands ?? [])
    .map((b) => normalizeCandidateKey(b))
    .filter((b) => b.length >= 3);

  const addPhrase = (
    raw: string,
    ev: Omit<CandidateEvidence, 'id'>,
    opts?: {
      allowSingleWord?: boolean;
      preferDisplay?: boolean;
      boost?: number;
      metrics?: CandidateMetric[];
      stripBrandSuffix?: boolean;
      skipBrandFilter?: boolean;
    },
  ) => {
    const cleaned = cleanCandidatePhrase(raw, opts?.stripBrandSuffix ?? false);
    const key = normalizeCandidateKey(cleaned);
    const isExtendedEligible =
      Boolean(
        qualifierProfile &&
        hasStrongQualifierMatch(cleaned, key, qualifierProfile),
      ) &&
      (ev.source === 'page_title' ||
        ev.source === 'serp_title' ||
        ev.source === 'page_h1' ||
        ev.source === 'page_h2');
    if (
      !isUsablePhrase(
        cleaned,
        key,
        opts?.allowSingleWord,
        opts?.skipBrandFilter,
        isExtendedEligible,
      )
    ) {
      return;
    }
    if (SCRAPED_PAGE_SOURCES.has(ev.source)) {
      // Real SEO search queries don't contain comma-separated marketing clauses
      if (cleaned.includes(',')) return;
      if (
        (ev.source === 'page_h2' || ev.source === 'page_h3') &&
        NON_KEYWORD_H2H3_RE.test(key)
      ) {
        return;
      }
      if (
        topicTokens.size > 0 &&
        !key.split(' ').some((t) => topicTokens.has(t))
      ) {
        return;
      }
      if (
        qualifierProfile &&
        hasConflictingBoxSubtype(cleaned, key, qualifierProfile)
      ) {
        return;
      }
    } else if (ev.source === 'related') {
      if (
        !isRelatedPhraseTopical(
          cleaned,
          key,
          seedKey,
          topicTokens,
          qualifierProfile,
        )
      ) {
        return;
      }
    }
    if (
      !opts?.skipBrandFilter &&
      detectUnrequestedLocation(
        key,
        input.seedKeyword,
        input.secondaryKeywords ?? [],
      ) !== null
    ) {
      return;
    }
    if (
      !opts?.skipBrandFilter &&
      isThirdPartyBrandPhrase(
        cleaned,
        key,
        brandSlugs,
        configuredBrandKeys,
        seedKey,
      )
    ) {
      return;
    }

    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        variants: new Set(),
        evidence: [],
        evidenceKeys: new Set(),
        metrics: [],
        metricKeys: new Set(),
        pageIntents: [],
        priorityBoost: 0,
      };
      buckets.set(key, bucket);
    }

    bucket.variants.add(cleaned);
    if (opts?.preferDisplay && !bucket.preferred) bucket.preferred = cleaned;
    bucket.priorityBoost = Math.max(bucket.priorityBoost, opts?.boost ?? 0);
    if (ev.pageIntent) bucket.pageIntents.push(ev.pageIntent);

    const evSig = `${ev.source}|${ev.url ?? ''}|${normalizeCandidateKey(ev.text)}`;
    if (!bucket.evidenceKeys.has(evSig)) {
      bucket.evidenceKeys.add(evSig);
      bucket.evidence.push(ev);
    }

    for (const m of opts?.metrics ?? []) {
      const mSig = `${m.name}|${m.provider}|${m.url ?? ''}|${m.value}`;
      if (!bucket.metricKeys.has(mSig)) {
        bucket.metricKeys.add(mSig);
        bucket.metrics.push(m);
      }
    }
  };

  // 1. Seed & secondary keywords
  if (input.seedKeyword.trim()) {
    addPhrase(
      input.seedKeyword,
      {
        source: 'seed',
        text: input.seedKeyword.trim(),
        url: null,
        domain: null,
        pageId: null,
        pageKind: null,
        pageIntent: null,
        serpPosition: null,
      },
      {
        allowSingleWord: true,
        preferDisplay: true,
        boost: 10,
        skipBrandFilter: true,
      },
    );
  }
  for (const kw of input.secondaryKeywords ?? []) {
    addPhrase(
      kw,
      {
        source: 'seed',
        text: kw.trim(),
        url: null,
        domain: null,
        pageId: null,
        pageKind: null,
        pageIntent: null,
        serpPosition: null,
      },
      { preferDisplay: true, boost: 8, skipBrandFilter: true },
    );
  }

  // 2. PAA / related if present from SERP provider
  for (const q of input.paa ?? []) {
    addPhrase(
      q,
      {
        source: 'paa',
        text: q.trim(),
        url: null,
        domain: null,
        pageId: null,
        pageKind: null,
        pageIntent: null,
        serpPosition: null,
      },
      { preferDisplay: true, boost: 7 },
    );
  }
  for (const r of input.related ?? []) {
    addPhrase(
      r,
      {
        source: 'related',
        text: r.trim(),
        url: null,
        domain: null,
        pageId: null,
        pageKind: null,
        pageIntent: null,
        serpPosition: null,
      },
      { preferDisplay: true, boost: 3 },
    );
  }

  // 3. Relevant competitor pages (exclude irrelevant, own-brand, social/marketplace, and off-topic subtype pages)
  for (const page of input.pages) {
    if (page.kind === 'irrelevant') continue;
    if (isExcludedCandidateDomain(page.domain)) continue;
    if (qualifierProfile && !isPageTopicalForSeed(page, qualifierProfile)) {
      continue;
    }

    const baseEv = {
      url: page.url,
      domain: page.domain,
      pageId: page.id,
      pageKind: page.kind,
      pageIntent: page.intent,
      serpPosition: page.position,
    };

    const isRoundup = isSupplierRoundupPage(page.title, page.h1);

    if (page.title) {
      const pageTitle = page.title;
      const source: CandidateSource = page.crawlError
        ? 'serp_title'
        : 'page_title';
      addPhrase(
        pageTitle,
        { ...baseEv, source, text: pageTitle },
        { stripBrandSuffix: true, boost: 4 },
      );
      const titleSegments = splitSegments(pageTitle);
      titleSegments.forEach((seg, idx) => {
        // In HTML <title>, the final segment after | or - is almost always the competitor site/brand name.
        if (titleSegments.length >= 2 && idx === titleSegments.length - 1) {
          const segKey = normalizeCandidateKey(seg);
          const segTokens = segKey.split(' ').filter(Boolean);
          const sharesSeed = segTokens.some(
            (t) => seedTokens.has(t) || allSeedTokens.has(t),
          );
          if (!sharesSeed) return;
        }
        addPhrase(seg, { ...baseEv, source, text: pageTitle }, { boost: 3 });
      });
    }

    if (page.h1) {
      const pageH1 = page.h1;
      addPhrase(
        pageH1,
        { ...baseEv, source: 'page_h1', text: pageH1 },
        { stripBrandSuffix: true, boost: 5 },
      );
      const h1Segments = splitSegments(pageH1);
      h1Segments.forEach((seg, idx) => {
        if (h1Segments.length >= 2 && idx === h1Segments.length - 1) {
          const segKey = normalizeCandidateKey(seg);
          const segTokens = segKey.split(' ').filter(Boolean);
          const sharesSeed = segTokens.some(
            (t) => seedTokens.has(t) || allSeedTokens.has(t),
          );
          if (!sharesSeed) return;
        }
        addPhrase(
          seg,
          { ...baseEv, source: 'page_h1', text: pageH1 },
          { boost: 4 },
        );
      });
    }

    for (const section of page.sections) {
      // On "Top 10 công ty/địa chỉ..." pages, numbered H2/H3 headings are almost exclusively competitor company names.
      if (isRoundup && LEADING_INDEX.test(section.text.trim())) {
        continue;
      }
      const source: CandidateSource =
        section.tag === 'h1'
          ? 'page_h1'
          : section.tag === 'h2'
            ? 'page_h2'
            : 'page_h3';
      const boost = section.tag === 'h1' ? 5 : section.tag === 'h2' ? 3 : 2;
      addPhrase(
        section.text,
        { ...baseEv, source, text: section.text },
        { boost },
      );
    }
  }

  // 4. DataForSEO ranked keywords (strictly preserving API-provided metrics)
  for (const dk of input.domainKeywords ?? []) {
    let domain: string | null = null;
    try {
      domain = new URL(dk.url).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      domain = null;
    }
    const metrics: CandidateMetric[] = [
      {
        name: 'rank_group',
        value: dk.rankGroup,
        provider: dk.provider,
        fetchedAt: dk.fetchedAt,
        url: dk.url,
      },
    ];
    if (dk.rankAbsolute !== null) {
      metrics.push({
        name: 'rank_absolute',
        value: dk.rankAbsolute,
        provider: dk.provider,
        fetchedAt: dk.fetchedAt,
        url: dk.url,
      });
    }
    if (dk.searchVolume !== null) {
      metrics.push({
        name: 'search_volume',
        value: dk.searchVolume,
        provider: dk.provider,
        fetchedAt: dk.fetchedAt,
        url: dk.url,
      });
    }
    addPhrase(
      dk.keyword,
      {
        source: 'dataforseo',
        text: dk.title ? `${dk.keyword} — ${dk.title}` : dk.keyword,
        url: dk.url,
        domain,
        pageId: null,
        pageKind: null,
        pageIntent: null,
        serpPosition: dk.rankGroup,
      },
      { preferDisplay: true, boost: 6, metrics },
    );
  }

  // Sort by source strength, multi-competitor domain coverage & evidence breadth, then cap at MAX_CANDIDATES
  const sorted = [...buckets.entries()]
    .map(([normalizedKey, bucket]) => {
      const uniqueUrls = new Set(
        bucket.evidence.map((e) => e.url).filter(Boolean),
      ).size;
      const uniqueDomains = new Set(
        bucket.evidence.map((e) => e.domain).filter(Boolean),
      ).size;
      const volume =
        bucket.metrics.find((m) => m.name === 'search_volume')?.value ?? -1;
      const effectiveUrls =
        uniqueDomains > 0
          ? Math.min(uniqueUrls, uniqueDomains * 2)
          : uniqueUrls;
      const effectiveEvidence =
        uniqueDomains > 0
          ? Math.min(bucket.evidence.length, uniqueDomains * 3)
          : bucket.evidence.length;
      const rankScore =
        bucket.priorityBoost * 10 +
        uniqueDomains * 12 +
        effectiveUrls * 4 +
        effectiveEvidence * 2;
      return { normalizedKey, bucket, rankScore, volume };
    })
    .sort(
      (a, b) =>
        b.rankScore - a.rankScore ||
        b.volume - a.volume ||
        a.normalizedKey.localeCompare(b.normalizedKey),
    )
    .slice(0, MAX_CANDIDATES);

  return sorted.map(({ normalizedKey, bucket }) => {
    const variants = [...bucket.variants];
    const keyword = pickCanonical(variants, bucket.preferred);
    const evidence: CandidateEvidence[] = bucket.evidence.map((e, idx) => ({
      id: `ev-${idx + 1}`,
      ...e,
    }));
    const intentHint = inferKeywordIntent(normalizedKey, bucket.pageIntents);
    return {
      keyword,
      normalizedKey,
      variants,
      evidence,
      metrics: bucket.metrics,
      intentHint,
    };
  });
}

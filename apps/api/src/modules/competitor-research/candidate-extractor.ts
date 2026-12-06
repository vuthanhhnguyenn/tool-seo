// Extract, normalize, and deduplicate keyword candidates strictly from traceable sources.
import type {
  CandidateEvidence,
  CandidateMetric,
  CandidateSource,
  Intent,
  PageKind,
} from '@seo/shared';
import { deaccent } from '../../core/rules/text/deaccent';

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
]);

const LEADING_INDEX =
  /^(?:(?:buoc|phan|muc|chuong)\s+)?\d+(?:\.\d+)*\s*[.):\-–—]\s*/i;

const TRAILING_BRAND_SEP = /\s+[|\-–—:]\s+[^|\-–—:]{2,40}$/;

/** Strip numbering, brand suffixes (for titles), and collapse whitespace. */
export function cleanCandidatePhrase(
  raw: string,
  stripBrandSuffix = false,
): string {
  let text = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  text = text.replace(LEADING_INDEX, '').trim();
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

function isUsablePhrase(
  text: string,
  key: string,
  allowSingleWord = false,
): boolean {
  if (!key || key.length < 4) return false;
  if (BOILERPLATE_KEYS.has(key)) return false;
  const words = key.split(' ').filter(Boolean);
  if (!allowSingleWord && words.length < 2) return false;
  if (words.length > 10 || text.length > 75) return false;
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

  const addPhrase = (
    raw: string,
    ev: Omit<CandidateEvidence, 'id'>,
    opts?: {
      allowSingleWord?: boolean;
      preferDisplay?: boolean;
      boost?: number;
      metrics?: CandidateMetric[];
      stripBrandSuffix?: boolean;
    },
  ) => {
    const cleaned = cleanCandidatePhrase(raw, opts?.stripBrandSuffix ?? false);
    const key = normalizeCandidateKey(cleaned);
    if (!isUsablePhrase(cleaned, key, opts?.allowSingleWord)) return;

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
      { allowSingleWord: true, preferDisplay: true, boost: 10 },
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
      { preferDisplay: true, boost: 8 },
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
      { preferDisplay: true, boost: 7 },
    );
  }

  // 3. Relevant competitor pages (exclude irrelevant pages)
  for (const page of input.pages) {
    if (page.kind === 'irrelevant') continue;

    const baseEv = {
      url: page.url,
      domain: page.domain,
      pageId: page.id,
      pageKind: page.kind,
      pageIntent: page.intent,
      serpPosition: page.position,
    };

    if (page.title) {
      const source: CandidateSource = page.crawlError
        ? 'serp_title'
        : 'page_title';
      addPhrase(
        page.title,
        { ...baseEv, source, text: page.title },
        { stripBrandSuffix: true, boost: 4 },
      );
      for (const seg of splitSegments(page.title)) {
        addPhrase(seg, { ...baseEv, source, text: page.title }, { boost: 3 });
      }
    }

    if (page.h1) {
      addPhrase(
        page.h1,
        { ...baseEv, source: 'page_h1', text: page.h1 },
        { stripBrandSuffix: true, boost: 5 },
      );
      for (const seg of splitSegments(page.h1)) {
        addPhrase(
          seg,
          { ...baseEv, source: 'page_h1', text: page.h1 },
          { boost: 4 },
        );
      }
    }

    for (const section of page.sections) {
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

  // Sort by source strength & evidence breadth, then cap at MAX_CANDIDATES
  const sorted = [...buckets.entries()]
    .map(([normalizedKey, bucket]) => {
      const uniqueUrls = new Set(
        bucket.evidence.map((e) => e.url).filter(Boolean),
      ).size;
      const volume =
        bucket.metrics.find((m) => m.name === 'search_volume')?.value ?? -1;
      const rankScore =
        bucket.priorityBoost * 10 + uniqueUrls * 5 + bucket.evidence.length * 2;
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

import type { SemanticKeywordCategory, SemanticKeywordItem } from '@seo/shared';
import { detectUnrequestedLocation } from './vn-location';

export type LsiSourcePage = {
  url: string;
  title: string | null;
  h1: string | null;
  metaDescription: string | null;
  contentExcerpt: string | null;
  headings: string[];
};

const STOPWORDS = new Set([
  'la',
  'va',
  'cua',
  'cho',
  'cac',
  'nhung',
  'mot',
  'duoc',
  'trong',
  'voi',
  'khi',
  'nay',
  'nay',
  'tai',
  'nhu',
  'de',
  'co',
  'khong',
  'tu',
  'den',
  'theo',
  'tren',
  'duoi',
  'sau',
  'truoc',
  'giua',
  'hay',
  'hoac',
  'nhung',
  'ma',
  'vi',
  'nen',
  'thi',
  'se',
  'da',
  'dang',
  'rat',
  'nhieu',
  'hon',
  'nhat',
  'ban',
  'chung',
  'toi',
  'quy',
  'khach',
  'hang',
  'san',
  'pham',
  'xem',
  'them',
  'lien',
  'he',
  'ngay',
  'trang',
  'chu',
  'gio',
  'hotline',
  'zalo',
  'facebook',
  'ban',
  'quyen',
  'chinh',
  'sach',
  'bao',
  'mat',
  'dieu',
  'khoan',
  'dang',
  'nhap',
  'ky',
  'tim',
  'kiem',
  'bai',
  'viet',
  'tin',
  'tuc',
  'danh',
  'muc',
  'chi',
  'tiet',
  'mua',
  'dat',
]);

/** Từ chung chung: một cụm chỉ gồm các từ này (hoặc có một từ là tên công ty) thì không đáng làm từ khóa. */
const GENERIC_TOKENS = new Set([
  'su',
  'dung',
  'kha',
  'nang',
  'qua',
  'trinh',
  'hieu',
  'yeu',
  'cau',
  'dac',
  'diem',
  'thiet',
  'ke',
  'moi',
  'truong',
  'doanh',
  'nghiep',
  'chat',
  'luong',
  'huong',
  'dan',
  'ket',
  'noi',
  'cam',
  'mau',
  'dep',
  'ty',
  'loai',
  'cac',
  'nhu',
  'cau',
  'gia',
  'tri',
  'thong',
  'tin',
  'noi',
  'dung',
  'phuong',
  'phap',
  'van',
  'de',
  'viec',
  'nguoi',
  'thuc',
  'hien',
  'tot',
  'nhat',
  'uy',
  'tin',
  'gia',
  're',
  'chuyen',
  'nghiep',
  'dich',
  'vu',
  'giai',
  'phap',
  'kinh',
  'nghiem',
  'nhieu',
  'lua',
  'chon',
  'phu',
  'hop',
  'tu',
  'van',
  'bao',
  'bi',
  'thanh',
  'cong',
  'san',
  'xuat',
  'nha',
  'may',
  'xuong',
]);

const BOILERPLATE_SUBSTRINGS = [
  'xem them',
  'lien he',
  'gio hang',
  'trang chu',
  'chinh sach',
  'dieu khoan',
  'dang nhap',
  'dang ky',
  'tim kiem',
  'hotline',
  'so dien thoai',
  'dia chi',
  'ban quyen',
  'tat ca',
  'san pham',
  'khach hang',
  'bai viet',
  'cong ty',
  'co phan',
  'tnhh',
  'ctcp',
  'cty',
  'sxtm',
  'tmdv',
  'jsc',
  'ltd',
];

export function normalizeLsiKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferSemanticCategory(
  normalized: string,
): SemanticKeywordCategory {
  if (
    /\b(micron|mic|mm|cm|kg|loi|giay|nhua|ldpe|hdpe|pe|pvc|opp|song|lop|do day|kho|kich thuoc|trong luong|quy cach|thong so|nguyen sinh)\b/.test(
      normalized,
    )
  ) {
    return 'spec_material';
  }
  if (
    /\b(pallet|thung|carton|dong goi|van chuyen|kho|xuong|quan tay|quan may|boc hang|ship|cod|xuat khau|cong nghiep|thuc pham|noi that)\b/.test(
      normalized,
    )
  ) {
    return 'application';
  }
  if (
    /\b(chong|tham|bui|am|rach|bam dinh|co gian|dan hoi|ben|trong suot|an toan|tiet kiem|bao ve|co dinh|chiu luc)\b/.test(
      normalized,
    )
  ) {
    return 'benefit_feature';
  }
  return 'synonym_context';
}

function tokenizeSentence(sentence: string): { raw: string; norm: string }[] {
  const cleaned = sentence
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(' ')
    .map((raw) => ({ raw: raw.trim(), norm: normalizeLsiKey(raw) }))
    .filter((t) => t.norm.length >= 2 && !/^\d+$/.test(t.norm));
}

function isValidPhrase(
  norms: string[],
  seedNorm: string,
  brandKeys: ReadonlySet<string>,
): boolean {
  if (norms.length < 2 || norms.length > 3) return false;
  if (STOPWORDS.has(norms[0]) || STOPWORDS.has(norms[norms.length - 1])) {
    return false;
  }
  const joined = norms.join(' ');
  if (joined.length < 5 || joined.length > 60) return false;
  if (joined === seedNorm) return false;
  if (BOILERPLATE_SUBSTRINGS.some((b) => joined.includes(b))) return false;
  // Tên công ty đối thủ (lấy từ tên miền): bỏ cả cụm
  const seedTokens = seedNorm.split(' ');
  if (
    !norms.some((n) => seedTokens.includes(n)) &&
    brandKeys.has(joined.replace(/ /g, ''))
  ) {
    return false;
  }
  // Require at least 2 non-stopword tokens
  const meaningful = norms.filter((n) => !STOPWORDS.has(n));
  if (meaningful.length < 2) return false;
  // Cụm chỉ gồm từ chung chung ("sử dụng", "khả năng"...) không mang nghĩa sản phẩm
  return norms.some((n) => !GENERIC_TOKENS.has(n));
}

/**
 * Mọi đoạn con liền nhau của nhãn tên miền ("baobiphuthanh" → "phuthanh", "biphu"...),
 * để nhận ra tên công ty đối thủ mà không cần danh sách riêng.
 */
function brandKeysFromPages(pages: LsiSourcePage[]): Set<string> {
  const keys = new Set<string>();
  for (const page of pages) {
    let host = '';
    try {
      host = new URL(page.url).hostname.replace(/^www\./, '');
    } catch {
      continue;
    }
    const label = normalizeLsiKey(host.split('.')[0]).replace(/ /g, '');
    for (let i = 0; i < label.length; i++) {
      for (let j = i + 4; j <= label.length; j++) keys.add(label.slice(i, j));
    }
  }
  return keys;
}

/**
 * Trích xuất cụm từ LSI (đồng xuất hiện trên nhiều trang đối thủ đã crawl) bằng thuật toán tần suất tài liệu (DF).
 * Hoàn toàn có bằng chứng thật (pageCount/totalPages), không tốn token AI.
 */
export function extractLsiFromPages(
  seedKeyword: string,
  pages: LsiSourcePage[],
  maxItems = 25,
): SemanticKeywordItem[] {
  const totalPages = pages.length;
  if (totalPages === 0) return [];

  const seedNorm = normalizeLsiKey(seedKeyword);
  const brandKeys = brandKeysFromPages(pages);
  const stats = new Map<
    string,
    {
      displayCounts: Map<string, number>;
      urls: Set<string>;
      headingHits: number;
    }
  >();

  for (const page of pages) {
    const blocks: { text: string; isHeading: boolean }[] = [
      ...(page.title ? [{ text: page.title, isHeading: true }] : []),
      ...(page.h1 ? [{ text: page.h1, isHeading: true }] : []),
      ...page.headings.map((h) => ({ text: h, isHeading: true })),
      ...(page.metaDescription
        ? [{ text: page.metaDescription, isHeading: false }]
        : []),
      ...(page.contentExcerpt
        ? [{ text: page.contentExcerpt, isHeading: false }]
        : []),
    ];

    const seenInPage = new Set<string>();
    for (const block of blocks) {
      const chunks = block.text.split(/[.,;:!?|\n/()–—-]+/);
      for (const chunk of chunks) {
        const tokens = tokenizeSentence(chunk);
        for (let n = 2; n <= 3; n++) {
          for (let i = 0; i <= tokens.length - n; i++) {
            const slice = tokens.slice(i, i + n);
            const norms = slice.map((t) => t.norm);
            if (!isValidPhrase(norms, seedNorm, brandKeys)) continue;
            const key = norms.join(' ');
            if (detectUnrequestedLocation(key, seedKeyword) !== null) continue;
            const display = slice.map((t) => t.raw).join(' ');

            let entry = stats.get(key);
            if (!entry) {
              entry = {
                displayCounts: new Map(),
                urls: new Set(),
                headingHits: 0,
              };
              stats.set(key, entry);
            }
            entry.displayCounts.set(
              display,
              (entry.displayCounts.get(display) ?? 0) + 1,
            );
            if (block.isHeading) entry.headingHits += 1;
            if (!seenInPage.has(key)) {
              seenInPage.add(key);
              entry.urls.add(page.url);
            }
          }
        }
      }
    }
  }

  const minPages = totalPages >= 4 ? 2 : 1;
  const ranked = [...stats.entries()]
    .filter(([, s]) => s.urls.size >= minPages)
    .map(([key, s]) => {
      const bestDisplay = [...s.displayCounts.entries()].sort(
        (a, b) => b[1] - a[1],
      )[0][0];
      const score = s.urls.size * 3 + Math.min(s.headingHits, 4);
      return {
        key,
        term: bestDisplay,
        pageCount: s.urls.size,
        urls: [...s.urls].slice(0, 5),
        score,
      };
    })
    .sort((a, b) => b.score - a.score || b.pageCount - a.pageCount);

  // Deduplicate sub-phrases that are completely contained inside a higher-ranked 3-word phrase with similar coverage
  const picked: typeof ranked = [];
  for (const cand of ranked) {
    if (picked.length >= maxItems) break;
    const redundant = picked.some(
      (p) =>
        (p.key.includes(cand.key) || cand.key.includes(p.key)) &&
        Math.abs(p.pageCount - cand.pageCount) <= 1,
    );
    if (redundant) continue;
    picked.push(cand);
  }

  return picked.map((item, idx) => ({
    id: `lsi-${idx + 1}-${item.key.replace(/\s+/g, '-')}`.slice(0, 64),
    term: item.term,
    normalizedKey: item.key,
    kind: 'lsi' as const,
    category: inferSemanticCategory(item.key),
    pageCount: item.pageCount,
    totalPages,
    selected: idx < 12,
    source: 'rule' as const,
    reason: `Xuất hiện trên ${item.pageCount}/${totalPages} trang đối thủ`,
    sampleUrls: item.urls,
  }));
}

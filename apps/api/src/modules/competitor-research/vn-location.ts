// Shared Vietnamese geographic location detector for Competitor Research (rule CO-07).
import { deaccent } from '../../core/rules/text/deaccent';

/** Normalized (deaccented, lowercase, space-separated) Vietnamese provinces, cities, districts & regions. */
export const VN_LOCATION_PHRASES: readonly string[] = [
  // Major cities & abbreviations
  'ha noi',
  'tp ha noi',
  'ho chi minh',
  'tp ho chi minh',
  'thanh pho ho chi minh',
  'tp hcm',
  'tphcm',
  'hcm',
  'sai gon',
  'da nang',
  'tp da nang',
  'hai phong',
  'can tho',
  // All 63 provinces / municipalities
  'an giang',
  'ba ria',
  'vung tau',
  'ba ria vung tau',
  'bac giang',
  'bac kan',
  'bac lieu',
  'bac ninh',
  'ben tre',
  'binh dinh',
  'binh duong',
  'binh phuoc',
  'binh thuan',
  'ca mau',
  'cao bang',
  'dak lak',
  'dak nong',
  'dien bien',
  'dong nai',
  'dong thap',
  'gia lai',
  'ha giang',
  'ha nam',
  'ha tinh',
  'hai duong',
  'hau giang',
  'hoa binh',
  'hung yen',
  'khanh hoa',
  'kien giang',
  'kon tum',
  'lai chau',
  'lam dong',
  'lang son',
  'lao cai',
  'long an',
  'nam dinh',
  'nghe an',
  'ninh binh',
  'ninh thuan',
  'phu tho',
  'phu yen',
  'quang binh',
  'quang nam',
  'quang ngai',
  'quang ninh',
  'quang tri',
  'soc trang',
  'son la',
  'tay ninh',
  'thai binh',
  'thai nguyen',
  'thanh hoa',
  'thua thien hue',
  'tp hue',
  'hue',
  'tien giang',
  'tra vinh',
  'tuyen quang',
  'vinh long',
  'vinh phuc',
  'yen bai',
  // Major provincial cities & industrial hubs
  'bien hoa',
  'nha trang',
  'da lat',
  'phu quoc',
  'quy nhon',
  'buon ma thuot',
  'tp vinh',
  'thanh pho vinh',
  'ha long',
  'di an',
  'thuan an',
  'thu dau mot',
  'ben cat',
  'tan uyen',
  'long thanh',
  'nhon trach',
  'trang bom',
  'long khanh',
  'phan thiet',
  'my tho',
  'rach gia',
  'long xuyen',
  'viet tri',
  'thai hoa',
  'dong hoi',
  'tam ky',
  'hoi an',
  'tuy hoa',
  'pleiku',
  // HCMC districts & suburbs
  'binh thanh',
  'thu duc',
  'tan binh',
  'tan phu',
  'go vap',
  'phu nhuan',
  'binh tan',
  'binh chanh',
  'can gio',
  'nha be',
  'hoc mon',
  'cu chi',
  // Hanoi districts & suburbs
  'cau giay',
  'dong da',
  'ba dinh',
  'hoan kiem',
  'hai ba trung',
  'hoang mai',
  'thanh xuan',
  'long bien',
  'nam tu liem',
  'bac tu liem',
  'tay ho',
  'ha dong',
  'thanh tri',
  'gia lam',
  'dong anh',
  'soc son',
  'hoai duc',
  'dan phuong',
  'thanh oai',
  'chuong my',
  'me linh',
  'son tay',
  'thuong tin',
  'phu xuyen',
  'quoc oai',
  'thach that',
  'ba vi',
  // Da Nang districts
  'hai chau',
  'thanh khe',
  'son tra',
  'ngu hanh son',
  'lien chieu',
  'cam le',
  'hoa vang',
  // Regions
  'mien bac',
  'mien nam',
  'mien trung',
  'dong nam bo',
  'tay nam bo',
  'tay nguyen',
  'dong bang song cuu long',
];

export const VN_LOCATION_SET = new Set<string>(VN_LOCATION_PHRASES);

export const VN_LOCATION_COMPACT_SET = new Set<string>(
  VN_LOCATION_PHRASES.map((p) => p.replace(/\s+/g, '')),
);

// Sort longest first so multi-word names match before shorter substrings
const SORTED_LOCATION_PHRASES = [...VN_LOCATION_PHRASES].sort(
  (a, b) => b.length - a.length,
);

const NUMBERED_DISTRICT_RE = /\b(?:quan|q)\s*(?:1[0-2]|[1-9])(?:\b|$)/;
const ADMIN_PREFIX_RE =
  /\b(?:huyen|thi xa|tinh|khu cong nghiep|kcn)\s+[a-z0-9]{2,}\b/;

function normalizeLocationText(raw: string): string {
  return deaccent(raw)
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts all Vietnamese geographic locations present in a normalized or raw phrase.
 */
export function extractLocations(raw: string): string[] {
  const norm = normalizeLocationText(raw);
  if (!norm) return [];
  const padded = ` ${norm} `;
  const found: string[] = [];

  for (const loc of SORTED_LOCATION_PHRASES) {
    if (padded.includes(` ${loc} `)) {
      found.push(loc);
    }
  }

  const districtMatch = norm.match(NUMBERED_DISTRICT_RE);
  if (districtMatch) {
    found.push(districtMatch[0].replace(/\s+/g, ' ').trim());
  }

  const adminMatch = norm.match(ADMIN_PREFIX_RE);
  if (adminMatch) {
    found.push(adminMatch[0].replace(/\s+/g, ' ').trim());
  }

  return found;
}

/**
 * Returns the first Vietnamese location found in `phrase` that was NOT requested in `seedContext`
 * (seed keyword + optional secondary keywords), or `null` if no unrequested location is present.
 */
export function detectUnrequestedLocation(
  phrase: string,
  seedKeyword: string,
  secondaryKeywords: string[] = [],
): string | null {
  const locations = extractLocations(phrase);
  if (locations.length === 0) return null;

  const allowedContext = normalizeLocationText(
    [seedKeyword, ...secondaryKeywords].filter(Boolean).join(' '),
  );
  const allowedPadded = allowedContext ? ` ${allowedContext} ` : '';

  // Also treat HCMC aliases (tphcm / tp hcm / ho chi minh / hcm / sai gon) as equivalent when seed explicitly requests HCMC
  const HCMC_ALIASES = new Set([
    'hcm',
    'tphcm',
    'tp hcm',
    'ho chi minh',
    'tp ho chi minh',
    'thanh pho ho chi minh',
    'sai gon',
  ]);
  const seedHasHcmc =
    allowedPadded.length > 0 &&
    [...HCMC_ALIASES].some((alias) => allowedPadded.includes(` ${alias} `));

  for (const loc of locations) {
    if (allowedPadded && allowedPadded.includes(` ${loc} `)) continue;
    if (seedHasHcmc && HCMC_ALIASES.has(loc)) continue;
    return loc;
  }

  return null;
}

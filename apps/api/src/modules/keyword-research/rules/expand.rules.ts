// Rules for AI keyword variants (spec rules §8, bước 2).
import { KeywordSourceSchema, type KeywordSource } from '@seo/shared';
import { normKey } from '../keyword';
import { words } from '../../../core/rules/text/normalize';
import type { Finding, Rule } from '../../../core/rules/engine/types';

export type Variant = { text: string; basedOn: string; source: KeywordSource };
export type ExpandInput = {
  seed: string;
  variants: Variant[];
  productFacts: string[];
  deliveryAreas: string[];
  competitors: string[];
};

const MAX_VARIANTS = 50;
const PRICE = /\d[\d.,]*\s*(d|dong|vnd|k|nghin|ngan|trieu)(?![a-z])/;
const PROMO = ['khuyen mai', 'giam gia', 'sale', 'flash sale', 'uu dai'];
const PLACES = [
  'ha noi',
  'ho chi minh',
  'sai gon',
  'tphcm',
  'hcm',
  'da nang',
  'hai phong',
  'can tho',
  'bac ninh',
  'bac giang',
  'binh duong',
  'dong nai',
  'long an',
  'hung yen',
  'hai duong',
  'vinh phuc',
  'thai nguyen',
  'nam dinh',
  'thanh hoa',
  'nghe an',
  'hue',
  'khanh hoa',
  'nha trang',
  'vung tau',
  'quang ninh',
  'ninh binh',
  'thai binh',
  'ha nam',
  'phu tho',
  'dak lak',
  'lam dong',
  'tay ninh',
  'binh phuoc',
  'quang nam',
  'quang ngai',
  'binh dinh',
];

const has = (text: string, phrase: string) =>
  ` ${normKey(text)} `.includes(` ${normKey(phrase)} `);

const perVariant = (
  id: string,
  check: (v: Variant, i: ExpandInput) => string | null,
): Rule<ExpandInput> => ({
  id,
  level: 'B',
  enforce: ['C'],
  check: (i) =>
    i.variants.flatMap((v): Finding[] => {
      const message = check(v, i);
      return message
        ? [{ ruleId: id, level: 'B', quote: v.text, message }]
        : [];
    }),
});

export const expandRules: Rule<ExpandInput>[] = [
  perVariant('KW-01', (v, i) => {
    const base = normKey(v.basedOn);
    const known = [...i.productFacts, ...i.deliveryAreas].some((f) =>
      normKey(f).includes(base),
    );
    return base.length >= 2 && known
      ? null
      : `"${v.basedOn}" không có trong catalog hoặc khu vực giao hàng`;
  }),
  perVariant('KW-02', (v) =>
    KeywordSourceSchema.safeParse(v.source).success
      ? null
      : 'Thiếu nguồn sinh hợp lệ',
  ),
  {
    id: 'KW-03',
    level: 'B',
    enforce: ['C'],
    check: (i) => {
      const out: Finding[] = i.variants
        .filter((v) => i.competitors.some((c) => has(v.text, c)))
        .map((v) => ({
          ruleId: 'KW-03',
          level: 'B',
          quote: v.text,
          message: 'Chứa tên đối thủ',
        }));
      for (const v of i.variants.slice(MAX_VARIANTS))
        out.push({
          ruleId: 'KW-03',
          level: 'B',
          quote: v.text,
          message: `Quá ${MAX_VARIANTS} biến thể cho một từ gốc`,
        });
      return out;
    },
  },
  perVariant('KW-04', (v, i) => {
    const key = normKey(v.text);
    if (PRICE.test(key)) return 'Chứa giá cụ thể';
    if (PROMO.some((p) => has(key, p))) return 'Chứa khuyến mãi';
    const place = PLACES.find(
      (p) =>
        has(key, p) &&
        !has(i.seed, p) &&
        !i.deliveryAreas.some((a) => has(a, p)),
    );
    return place ? `Địa danh "${place}" ngoài khu vực giao hàng` : null;
  }),
  perVariant('KW-06', (v) => {
    const length = words(v.text).length;
    return length >= 2 && length <= 8 ? null : 'Từ khóa phải dài 2 đến 8 từ';
  }),
  {
    id: 'KW-05',
    level: 'B',
    enforce: ['C'],
    check: (i) => {
      const seen = new Set<string>();
      return i.variants.flatMap((v): Finding[] => {
        const key = normKey(v.text);
        if (!seen.has(key)) {
          seen.add(key);
          return [];
        }
        return [
          {
            ruleId: 'KW-05',
            level: 'B',
            quote: v.text,
            message: 'Trùng biến thể',
          },
        ];
      });
    },
  },
];

// Rules for AI keyword variants (spec rules §8, bước 2).
import { KeywordSourceSchema, type KeywordSource } from '@seo/shared';
import { normKey } from '../keyword';
import { words } from '../../../core/rules/text/normalize';
import type { Finding, Rule } from '../../../core/rules/engine/types';

export type Variant = { text: string; source: KeywordSource };
export type ExpandInput = {
  seed: string;
  variants: Variant[];
  productFacts: string[];
  deliveryAreas: string[];
  competitors: string[];
};

const MAX_VARIANTS = 25;
// Openings the model likes to stamp onto every keyword; each may appear twice.
const TEMPLATES = ['gia', 'noi mua', 'cach chon', 'so sanh'];
const MAX_PER_TEMPLATE = 2;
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

// Words of a seed that say what the buyer wants to do, not which product it is.
export const INTENT_WORDS = new Set(
  'gia mua ban si le re loai noi o dau cach nao tot nhat bao nhieu la gi cua cho'.split(
    ' ',
  ),
);

/** The product words of each seed ("giá màng PE" → màng, pe). */
const topics = (seed: string): string[][] =>
  seed
    .split(',')
    .map((s) => normKey(s).split(' ').filter(Boolean))
    .map((all) => {
      const product = all.filter((w) => !INTENT_WORDS.has(w));
      return product.length ? product : all;
    })
    .filter((t) => t.length > 0);

/** Whether a keyword still names the product of one of the seeds. */
export function onTopic(text: string, seed: string): boolean {
  const have = new Set(normKey(text).split(' '));
  return topics(seed).some((topic) => {
    if (topic.every((word) => have.has(word))) return true;
    const sameTapeName =
      topic.length >= 2 &&
      have.has('bang') &&
      ((topic[0] === 'bang' && topic[1] === 'keo' && have.has('dinh')) ||
        (topic[0] === 'bang' && topic[1] === 'dinh' && have.has('keo')));
    return sameTapeName && topic.slice(2).every((word) => have.has(word));
  });
}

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
  // A variant must still name the product of a seed, in any order.
  perVariant('KW-07', (v, i) =>
    onTopic(v.text, i.seed)
      ? null
      : `Lạc chủ đề: phải chứa đủ các từ của từ gốc "${i.seed}"`,
  ),
  perVariant('KW-06', (v) => {
    const length = words(v.text).length;
    return length >= 2 && length <= 8 ? null : 'Từ khóa phải dài 2 đến 8 từ';
  }),
  {
    id: 'KW-08',
    level: 'B',
    enforce: ['C'],
    check: (i) => {
      const used = new Map<string, number>();
      return i.variants.flatMap((v): Finding[] => {
        const key = ` ${normKey(v.text)} `;
        const t = TEMPLATES.find((p) => key.startsWith(` ${p} `));
        if (!t) return [];
        const n = (used.get(t) ?? 0) + 1;
        used.set(t, n);
        return n > MAX_PER_TEMPLATE
          ? [
              {
                ruleId: 'KW-08',
                level: 'B',
                quote: v.text,
                message: `Nhân khuôn: quá ${MAX_PER_TEMPLATE} từ mở bằng "${t}"`,
              },
            ]
          : [];
      });
    },
  },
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

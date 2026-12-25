// Rules that compare the article with the facts the user allowed and the
// reference catalog (spec §4 and §7). No per-section sources anymore.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import {
  containsPhrase,
  nfc,
  normalizeNumbers,
  sentences,
} from '../text/normalize';
import { fullText } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

export type { ArticleCheckInput };

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  level: Level,
  check: (i: ArticleCheckInput, cfg: RuleConfig) => Out[],
): Rule<ArticleCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

const short = (s: string) => s.trim().split(/\s+/).slice(0, 20).join(' ');
const FACTS_LABEL = 'Thông tin của Hupuna cho bài này';

/**
 * A listed phrase may appear only if the user's facts say it too, or, with
 * `catalog`, the reference catalog.
 */
const needsBacking = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
  catalog = true,
) =>
  rule(id, level, ({ draft, facts, catalogText }, cfg) => {
    const allowed = catalog ? `${facts}\n${catalogText}` : facts;
    return sentences(fullText(draft)).flatMap((sentence) =>
      pick(cfg)
        .filter(
          (x) => containsPhrase(sentence, x) && !containsPhrase(allowed, x),
        )
        .map((x) => ({
          quote: short(sentence),
          message: `${message}: "${x}"`,
        })),
    );
  });

/**
 * Money in the text: a number with a currency, or a large number right after the
 * word "giá". "đánh giá 5 sao" and "5 nghìn lần" are counts, not prices.
 */
const MONEY =
  /(\d+(?:[.,]\d+)*)\s*(đ|đồng|vnđ|vnd|k|(?:nghìn|triệu)(?!\s+(?:lần|tấn|người|khách|sản phẩm|đơn|hộp|thùng|cuộn|chiếc|cái|túi|mét)(?![\p{L}])))(?![\p{L}])/giu;
const PRICE_AFTER_GIA =
  /(?<!đánh\s)(?<![\p{L}\p{N}])giá(?![\p{L}])\s*[:-]?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,})(?!\s*%)/giu;

function moneyValues(text: string): { value: string; index: number }[] {
  const out: { value: string; index: number }[] = [];
  for (const m of nfc(text).matchAll(MONEY)) {
    const value = normalizeNumbers(m[0])[0];
    if (value) out.push({ value, index: m.index ?? 0 });
  }
  for (const m of nfc(text).matchAll(PRICE_AFTER_GIA)) {
    const value = normalizeNumbers(m[1])[0];
    if (value) out.push({ value, index: m.index ?? 0 });
  }
  return out;
}

/**
 * "kho", "nhà máy", "chứng nhận" are claims only when the sentence says Hupuna
 * has them. Keeping tape "trong kho" or delivering to "nhà máy của bạn" is not.
 */
const PLACE = '(kho|nhà máy|chứng nhận)(?![\\p{L}])';
const OWNED = [
  `hupuna\\s+(?:(?:hiện|đang|đã)\\s+)*(?:có|sở hữu|vận hành|đạt|được cấp|với)\\s+(?:(?:hệ thống|tổng|nhà|các|những|\\d+)\\s+)*${PLACE}`,
  `${PLACE}(?:\\s+(?:hàng|xưởng|bãi|sản xuất))?\\s+(?:(?:của|tại)\\s+)?hupuna`,
  `(?:tổng|hệ thống)\\s+${PLACE}`,
].map((source) => new RegExp(source, 'u'));

/** A number with a physical unit, in canonical form ("5 mm" -> "5mm", "17 micron" -> "17µm"). */
const SPEC_UNIT =
  /(\d+(?:[.,]\d+)*)\s*(m2|micron|micromet|micrômet|mic|µm|μm|um|mm|cm|dm|km|kg|gram|gr|mg|gsm|g|lớp|cuộn|tấn|lít|m)(?![\p{L}])/giu;
const UNIT_ALIAS: Record<string, string> = {
  mic: 'µm',
  micron: 'µm',
  micromet: 'µm',
  micrômet: 'µm',
  µm: 'µm',
  μm: 'µm',
  um: 'µm',
};

function specTokens(text: string): string[] {
  const out: string[] = [];
  for (const m of nfc(text).matchAll(SPEC_UNIT)) {
    let n = m[1];
    n = /^\d{1,3}(\.\d{3})+$/.test(n)
      ? n.replace(/\./g, '')
      : n.replace(',', '.');
    const unit = UNIT_ALIAS[m[2].toLowerCase()] ?? m[2].toLowerCase();
    out.push(n + unit);
  }
  return out;
}

/** Kinds of carton every reader knows, not a measurement to confirm. */
const COMMON_SPEC = new Set(['2lớp', '3lớp', '5lớp', '7lớp']);

/** A percentage or a range of them, in canonical form ("150–200%" -> "150%", "200%"). */
const PERCENT =
  /(?<![\d.,])(\d+(?:[.,]\d+)?)(?:\s*(?:-|–|—|đến|tới)\s*(\d+(?:[.,]\d+)?))?\s*%/giu;

function percentTokens(text: string): string[] {
  const out: string[] = [];
  for (const m of nfc(text).matchAll(PERCENT))
    for (const n of [m[1], m[2]]) if (n) out.push(`${n.replace(',', '.')}%`);
  return out;
}

/**
 * "từ 300 hộp" is Hupuna's rule for ordering made-to-size boxes. It says nothing
 * about film, tape or bags, which are not counted in boxes.
 */
const BOX_THRESHOLD =
  /(?:trên|từ|tối thiểu|ít nhất|hơn|vượt)\s+\d+(?:[.,]\d{3})*\s+hộp(?![\p{L}])/iu;
// Accents stay: without them "phù hợp" in a title would read as "hộp" and switch WR-86 off.
const BOX_TOPIC = /(?<!\p{L})(?:hộp|thùng|carton|box)(?!\p{L})/iu;

const ASSUMED = /(?:giả định|giả sử)(?!\p{L})/iu;
const SUM = /(\d[\d.,]*)\s*(?:đ|đồng)?\s*[÷×]\s*(\d[\d.,]*)[^=\d]{0,12}=/gu;
const bareNumber = (raw: string) =>
  normalizeNumbers(raw)[0]?.replace(/[^\d.]/g, '');

/** Results of "20.000 ÷ 100 = 200đ" that are right and start from a price already allowed. */
function workedResults(sentence: string, allowed: Set<string>): Set<string> {
  const text = nfc(sentence).replaceAll('**', '');
  const out = new Set<string>();
  for (const m of text.matchAll(SUM)) {
    const [a, b] = [bareNumber(m[1]), bareNumber(m[2])];
    const result = bareNumber(text.slice(m.index + m[0].length).trimStart());
    if (!a || !b || !result || !(allowed.has(a) || allowed.has(b))) continue;
    const right = [Number(a) / Number(b), Number(a) * Number(b)].some(
      (n) => Math.abs(n - Number(result)) <= Math.max(1, n * 0.01),
    );
    if (right) out.add(result);
  }
  return out;
}

/** Names of standards and legal documents, whole ("QCVN 12-1:2011/BYT", "Nghị định 08/2022/NĐ-CP"). */
const CODE_PATTERNS = [
  /(?<![\p{L}\p{N}])(?:QCVN|TCVN|TCCS|ISO|ASTM|EN|DIN|JIS|TAPPI|FEFCO|ISTA|BRCGS|FSSC)(?:[\s/-]+(?:ISO|IEC|EN|TS|TR))?[\s-]*[A-Z]?\d[\p{L}\d.:/-]*/gu,
  /(?<!\p{L})(?:Nghị định|Thông tư|Quyết định|Luật|Nghị quyết|Chỉ thị)(?:\s+số)?\s+\d+\/\d{4}[\p{L}\d/-]*/giu,
  /(?<!\p{L})(?:Regulation|Quy định|Chỉ thị|Directive)\s*\((?:EU|EC)\)\s*(?:No\.?\s*)?\d+\/\d+/giu,
  /(?<!\p{L})(?:21\s*)?CFR\s*(?:Part\s*)?\d+(?:\.\d+)*/gu,
];
/** FEFCO box codes are names of box styles, explained by the article itself. */
const BOX_CODE = /^FEFCO/;

const codesIn = (text: string): string[] =>
  CODE_PATTERNS.flatMap((re) =>
    [...nfc(text).matchAll(re)].map((m) => m[0].replace(/[.,:/-]+$/, '')),
  ).filter((code) => !BOX_CODE.test(code));
/** "QCVN 12-1:2011/BYT" and "qcvn 12-1" name the same document: the body and number before the year. */
const codeKey = (code: string) =>
  code
    .toLowerCase()
    .replace(/\s+số\s+/, ' ')
    .replace(/:\d{4}.*$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
const squash = (text: string) =>
  nfc(text)
    .toLowerCase()
    .replace(/\s+số\s+(?=\d)/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '');

const SOURCED = 'có trong nguồn đã đọc, nên mở nguồn so lại';
const UNSOURCED = 'chưa thấy trong nguồn nào đã đọc';
const origin = (known: boolean) => (known ? SOURCED : UNSOURCED);

/** Sales phrases that do not praise Hupuna by themselves. */
const NOT_PRAISE = new Set([
  'đặc biệt',
  'không chỉ',
  'không những',
  'mang đến',
  'sở hữu',
]);

/** "tối ưu chi phí" tells the reader what to do, "giải pháp tối ưu" praises. */
const TO_OPTIMISE =
  /tối ưu(?: hóa| hoá)?(?= (?:chi phí|diện tích|không gian|kích thước|thời gian|quy trình|vận chuyển))/gu;

/** "Bài viết dưới đây, Hupuna đi qua…": Hupuna is the narrator, so a sales word there praises something else. */
const NARRATES =
  /(?:bài viết|bài này|dưới đây).*hupuna (?:sẽ |cùng bạn )?(?:đi qua|chia sẻ|hướng dẫn|tổng hợp|trình bày|giải thích|phân tích)/u;

export const sourceRules: Rule<ArticleCheckInput>[] = [
  needsBacking(
    'G-01',
    'H',
    (c) => c.commitments,
    `Cam kết hoặc chính sách không có trong "${FACTS_LABEL}"`,
    false,
  ),
  needsBacking(
    'WR-29',
    'W',
    (c) => c.safetyClaims,
    'Tuyên bố an toàn, y tế, môi trường không có trong thông tin hay catalog',
  ),
  needsBacking(
    'WR-21',
    'W',
    (c) => c.storyClaims,
    'Chuyện khách hàng hoặc thử nghiệm không có trong thông tin hay catalog',
  ),
  needsBacking('WR-26', 'W', (c) => c.estimates, 'Ước đoán thay dữ liệu'),
  rule('WR-60', 'H', ({ draft, facts }) => {
    const allowed = new Set(normalizeNumbers(facts));
    const out: Out[] = [];
    for (const s of sentences(fullText(draft))) {
      const assumed = ASSUMED.test(nfc(s));
      const worked = workedResults(s, allowed);
      for (const { value } of moneyValues(s)) {
        const bare = value.replace(/[^\d.]/g, '');
        if (allowed.has(value) || (bare && allowed.has(bare))) continue;
        // Told to the reader as an assumption, or shown as the result of a sum on known prices.
        if (bare && (assumed || worked.has(bare))) {
          allowed.add(bare);
          continue;
        }
        out.push({
          quote: short(s),
          message: `Giá không có trong "${FACTS_LABEL}": "${value}"`,
        });
        break;
      }
    }
    return out;
  }),
  rule('WR-61', 'H', ({ draft, facts }, cfg) => {
    const out: Out[] = [];
    for (const s of sentences(fullText(draft))) {
      const low = nfc(s).toLowerCase().replace(TO_OPTIMISE, '');
      if (!low.includes('hupuna')) continue;
      const hits = new Set<string>();
      const scale =
        /\d+(?:[.,]\d+)*\s*(?:năm|khách hàng|khách|nhân viên)/iu.exec(low);
      if (scale) hits.add(scale[0].trim());
      for (const pattern of OWNED) {
        const owned = pattern.exec(low);
        if (owned) hits.add(owned[1]);
      }
      for (const p of [
        ...cfg.superlatives,
        ...(NARRATES.test(low) ? [] : cfg.salesPhrases),
      ])
        if (!NOT_PRAISE.has(p) && containsPhrase(low, p)) hits.add(p);
      for (const h of hits)
        if (!containsPhrase(facts, h))
          out.push({
            quote: short(s),
            message: `Tuyên bố về Hupuna không có trong "${FACTS_LABEL}": "${h}"`,
          });
    }
    return out;
  }),
  rule('WR-62', 'W', ({ draft, facts, catalogText, readingText }) => {
    const read = new Set(specTokens(readingText ?? ''));
    const allowed = new Set([
      ...normalizeNumbers(facts),
      ...specTokens(facts),
      ...normalizeNumbers(catalogText),
      ...specTokens(catalogText),
    ]);
    const out: Out[] = [];
    // Each number is reported once, where it is first written.
    const seen = new Set<string>();
    for (const s of sentences(fullText(draft))) {
      // "25 + 2 + 2 = 29 cm" is a worked example, not a claim about a product.
      if (/\d\s*\p{L}*\s*[+=]\s*\d/u.test(s)) continue;
      const tokens = specTokens(s).filter(
        (t) => !allowed.has(t) && !COMMON_SPEC.has(t) && !seen.has(t),
      );
      for (const t of tokens) seen.add(t);
      if (tokens.length === 0) continue;
      out.push({
        quote: short(s),
        message: `Thông số cần người duyệt kiểm (không có trong catalog tham khảo${readingText ? `, ${origin(tokens.every((t) => read.has(t)))}` : ''}): ${tokens
          .map((t) => `"${t}"`)
          .join(', ')}`,
      });
    }
    return out;
  }),
  rule('WR-85', 'W', ({ draft, facts, catalogText, readingText }) => {
    const read = new Set(percentTokens(readingText ?? ''));
    const allowed = new Set([
      ...percentTokens(facts),
      ...percentTokens(catalogText),
    ]);
    const out: Out[] = [];
    for (const s of sentences(fullText(draft))) {
      const tokens = percentTokens(s).filter((t) => !allowed.has(t));
      if (tokens.length === 0) continue;
      out.push({
        quote: short(s),
        message: `Tỷ lệ phần trăm cần người duyệt kiểm (không có trong catalog tham khảo hay thông tin${readingText ? `, ${origin(tokens.every((t) => read.has(t)))}` : ''}): ${[
          ...new Set(tokens),
        ]
          .map((t) => `"${t}"`)
          .join(', ')}`,
      });
    }
    return out;
  }),
  rule('WR-92', 'W', ({ draft, faq, facts, catalogText, readingText }) => {
    const given = squash(`${facts}\n${catalogText}`);
    const read = squash(readingText ?? '');
    const out: Out[] = [];
    const seen = new Set<string>();
    const text = [fullText(draft), ...(faq ?? []).map((f) => f.answer)];
    for (const s of text.flatMap(sentences)) {
      const codes = codesIn(s).filter((code) => {
        const key = codeKey(code);
        if (seen.has(key) || given.includes(key)) return false;
        seen.add(key);
        return true;
      });
      if (codes.length === 0) continue;
      out.push({
        quote: short(s),
        message: `Tiêu chuẩn, quy định cần người duyệt kiểm (${origin(codes.every((code) => read.includes(codeKey(code))))}; xem còn hiệu lực và đúng loại hàng không): ${codes.map((code) => `"${code}"`).join(', ')}`,
      });
    }
    return out;
  }),
  rule('WR-86', 'H', ({ draft }) => {
    if (BOX_TOPIC.test(nfc(`${draft.focusKeyword} ${draft.title}`))) return [];
    const out: Out[] = [];
    for (const s of sentences(fullText(draft))) {
      const found = BOX_THRESHOLD.exec(nfc(s));
      if (!found) continue;
      out.push({
        quote: short(s),
        message: `Ngưỡng "${found[0].trim()}" là chính sách tính theo hộp, không áp dụng cho bài về "${draft.focusKeyword}". Bỏ ngưỡng này hoặc ghi [CẦN BỔ SUNG: …]`,
      });
    }
    return out;
  }),
];

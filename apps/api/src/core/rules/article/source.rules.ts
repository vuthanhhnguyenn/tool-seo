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

/** A listed phrase may appear only if the user's facts or the reference catalog say it too. */
const needsBacking = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
) =>
  rule(id, level, ({ draft, facts, catalogText }, cfg) => {
    const allowed = `${facts}\n${catalogText}`;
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

/** Money in the text: a number with a currency, or a number right after the word "giá". */
const MONEY =
  /(\d+(?:[.,]\d+)*)\s*(đ|đồng|vnđ|vnd|k|nghìn|triệu)(?![\p{L}])/giu;
const PRICE_AFTER_GIA =
  /(?<![\p{L}\p{N}])giá(?![\p{L}])\s*[:-]?\s*(\d+(?:[.,]\d+)*)(?!\s*%)/giu;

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

/** A number with a physical unit, in canonical form ("5 mm" -> "5mm", "17 micron" -> "17µm"). */
const SPEC_UNIT =
  /(\d+(?:[.,]\d+)*)\s*(m2|micron|micromet|micrômet|mic|µm|μm|um|mm|cm|dm|km|kg|gram|gr|mg|gsm|g|lớp|cuộn|tấn|lít|m)(?![\p{L}])/giu;
const UNIT_ALIAS: Record<string, string> = {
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

export const sourceRules: Rule<ArticleCheckInput>[] = [
  needsBacking(
    'G-01',
    'H',
    (c) => c.commitments,
    `Cam kết hoặc chính sách không có trong "${FACTS_LABEL}"`,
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
      for (const { value } of moneyValues(s)) {
        const bare = value.replace(/[^\d.]/g, '');
        if (allowed.has(value) || (bare && allowed.has(bare))) continue;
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
      const low = nfc(s).toLowerCase();
      if (!low.includes('hupuna')) continue;
      const hits = new Set<string>();
      const scale =
        /\d+(?:[.,]\d+)*\s*(?:năm|khách hàng|khách|nhân viên)/iu.exec(low);
      if (scale) hits.add(scale[0].trim());
      for (const w of ['kho', 'nhà máy', 'chứng nhận'])
        if (containsPhrase(low, w)) hits.add(w);
      for (const p of cfg.superlatives) if (containsPhrase(low, p)) hits.add(p);
      for (const h of hits)
        if (!containsPhrase(facts, h))
          out.push({
            quote: short(s),
            message: `Tuyên bố về Hupuna không có trong "${FACTS_LABEL}": "${h}"`,
          });
    }
    return out;
  }),
  rule('WR-62', 'W', ({ draft, facts, catalogText }) => {
    const allowed = new Set([
      ...normalizeNumbers(facts),
      ...specTokens(facts),
      ...normalizeNumbers(catalogText),
      ...specTokens(catalogText),
    ]);
    const out: Out[] = [];
    for (const s of sentences(fullText(draft))) {
      const tokens = specTokens(s).filter((t) => !allowed.has(t));
      if (tokens.length === 0) continue;
      out.push({
        quote: short(s),
        message: `Thông số cần người duyệt kiểm (không có trong catalog tham khảo): ${tokens
          .map((t) => `"${t}"`)
          .join(', ')}`,
      });
    }
    return out;
  }),
];

// Voice warnings (spec 2026-12-15): repetition, dangling clauses, flat rhythm, talking about sources.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Rule } from '../engine/types';
import { containsPhrase, findPhrase, nfc, sentences, words } from '../text/normalize';
import { fullText, paragraphs } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

const MIN_PARAGRAPHS = 6;
const KEYWORD_SHARE = 0.5;
const PHRASE_SHARE = 0.4;
const MIN_WORDS = 300;
const DANGLING_PER_1000 = 2;
const MIN_SENTENCES = 5;
const MIN_STDEV = 4;
const SHORT_SENTENCE = 10;
const QUOTE_WORDS = 20;

const PLACEHOLDER = /\[CẦN BỔ SUNG:[^\]]*\]/giu;
const DANGLING = /,\s*(?:từ đó\s+)?(?:giúp|nhằm|góp phần)\s[^,]*[.!?…]?$/u;

const short = (s: string) =>
  s.trim().split(/\s+/).slice(0, QUOTE_WORDS).join(' ');

/** Prose only: table rows and placeholders do not count as sentences. */
function prose(text: string): string {
  return text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('|'))
    .join('\n')
    .replace(PLACEHOLDER, ' ');
}

const rule = (
  id: string,
  check: (
    i: ArticleCheckInput,
    cfg: RuleConfig,
  ) => Omit<Finding, 'ruleId' | 'level'>[],
): Rule<ArticleCheckInput> => ({
  id,
  level: 'W',
  enforce: ['C'],
  check: (i, cfg) =>
    check(i, cfg).map((f) => ({ ruleId: id, level: 'W', ...f })),
});

function grams(text: string, n: number): Set<string> {
  const ws = words(text).map((w) => w.toLowerCase());
  const out = new Set<string>();
  for (let k = 0; k + n <= ws.length; k++)
    out.add(ws.slice(k, k + n).join(' '));
  return out;
}

function stdev(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
}

export const voiceRules: Rule<ArticleCheckInput>[] = [
  rule('WR-80', ({ draft }, cfg) => sentences(prose(fullText(draft))).flatMap((sentence) => {
    const ranges = cfg.plausibleRanges.filter(({ subject, requires }) =>
      findPhrase(sentence, subject).length && (!requires || findPhrase(sentence, requires).length),
    );
    return Array.from(sentence.matchAll(/(?<![\p{L}\p{N}.,])(\d+(?:[.,]\d+)?)\s*(cm|mm|micron|µm|μm|lớp)(?![\p{L}\p{N}])/giu))
      .flatMap(([, raw, unit]) => {
        const value = Number(raw.replace(',', '.'));
        const range = ranges.find((r) => r.unit === unit.toLowerCase().replace('μm', 'micron').replace('µm', 'micron')
          && (value < r.min || value > r.max));
        return range ? [{ quote: short(sentence), message: 'Số liệu vô lý: ' + raw + ' ' + unit + ' cho ' + range.subject }] : [];
      });
  })),
  rule('WR-81', ({ draft }) => {
    const keyword = nfc(draft.focusKeyword).toLowerCase().trim();
    const tokens = words(keyword);
    if (!tokens.length) return [];
    return sentences(prose(fullText(draft))).flatMap((sentence) => {
      const clean = sentence.replace(/\*\*/g, '').toLowerCase();
      const start = keyword + ' là ';
      if (!clean.startsWith(start) || /\d/.test(clean)) return [];
      const defined = sentence.replace(/\*\*/g, '').slice(start.length);
      if (words(defined).some((token) => /^\p{Lu}/u.test(token) && !tokens.includes(token.toLowerCase()))) return [];
      const tail = new Set(words(defined.toLowerCase()).slice(0, 12));
      return tokens.filter((token) => tail.has(token)).length / tokens.length >= 0.7
        ? [{ quote: sentence, message: 'Định nghĩa vòng tròn: câu chỉ nhắc lại các chữ của từ khóa' }] : [];
    });
  }),
  rule('WR-75', ({ draft }) => {
    const ps = paragraphs(draft).map(prose);
    if (ps.length < MIN_PARAGRAPHS || words(ps.join(' ')).length < MIN_WORDS)
      return [];
    const out: Omit<Finding, 'ruleId' | 'level'>[] = [];
    const withKeyword = ps.filter(
      (p) => findPhrase(p, draft.focusKeyword).length > 0,
    ).length;
    if (withKeyword / ps.length > KEYWORD_SHARE)
      out.push({
        quote: draft.focusKeyword,
        message: `Từ khóa chính lặp ở ${withKeyword}/${ps.length} đoạn; từ câu thứ hai dùng tên ngắn`,
      });
    const keywords = [
      draft.focusKeyword,
      ...Object.values(draft.secondary).flat(),
    ]
      .map((k) => nfc(k).toLowerCase())
      .filter(Boolean);
    const counts = new Map<string, number>();
    for (const p of ps)
      for (const n of [4, 5])
        for (const g of grams(p, n)) counts.set(g, (counts.get(g) ?? 0) + 1);
    const repeated = [...counts]
      .filter(
        ([g, c]) =>
          c / ps.length > PHRASE_SHARE &&
          !keywords.some((k) => k.includes(g) || g.includes(k)),
      )
      .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0];
    if (repeated)
      out.push({
        quote: repeated[0],
        message: `Cụm "${repeated[0]}" lặp ở ${repeated[1]}/${ps.length} đoạn`,
      });
    return out;
  }),
  rule('WR-76', ({ draft }) => {
    const text = prose(fullText(draft));
    const count = words(text).length;
    if (count < MIN_WORDS) return [];
    const hits = sentences(text).filter((s) => DANGLING.test(s));
    if ((hits.length * 1000) / count <= DANGLING_PER_1000) return [];
    return [
      {
        quote: short(hits[Math.min(hits.length - 1, 2)]),
        message: `Đuôi câu treo ", giúp/nhằm…" dùng ${hits.length} lần`,
      },
    ];
  }),
  rule('WR-77', ({ draft }) =>
    draft.sections.flatMap((s) => {
      const lens = sentences(prose(s.text)).map((x) => words(x).length);
      if (lens.length < MIN_SENTENCES) return [];
      if (stdev(lens) >= MIN_STDEV && lens.some((n) => n <= SHORT_SENTENCE))
        return [];
      return [
        {
          quote: s.heading,
          message: `Nhịp câu đều trong mục "${s.heading}": xen câu ngắn với câu dài`,
        },
      ];
    }),
  ),
  rule('WR-78', ({ draft, faq }, cfg) => {
    const body = [prose(fullText(draft)), ...(faq ?? []).map(({ answer }) => prose(answer))]
      .flatMap(sentences);
    const seen = new Set<string>();
    return cfg.sourceTalk.flatMap((p) => {
      const sentence = body.find((s) => !seen.has(s) && containsPhrase(s, p));
      if (!sentence) return [];
      seen.add(sentence);
      return [{
        quote: short(sentence),
        message: 'Kể chuyện nguồn với người đọc: "' + p + '"; ghi [CẦN BỔ SUNG] thay vì giải thích nguồn',
      }];
    });
  }),
  rule('WR-83', ({ draft }, cfg) => paragraphs(draft).flatMap((paragraph) => {
    if (/^(\||[-*]\s|\d+[.)]\s)/.test(paragraph)) return [];
    const text = sentences(prose(paragraph));
    if (text.length !== 1 || !cfg.linkLeadIns.some((p) => containsPhrase(text[0], p))) return [];
    return [{ quote: text[0], message: 'Câu chỉ để dẫn link, không thêm thông tin' }];
  })),
  rule('WR-84', ({ draft, faq }) => {
    if (!faq?.length) return [];
    const body = grams(prose(fullText(draft)), 4);
    const repeatsBody = (text: string): boolean => {
      const own = grams(text, 4);
      return own.size >= 8 && [...own].filter((g) => body.has(g)).length * 2 >= own.size;
    };
    return faq.flatMap(({ question, answer }) => {
      // The first sentence is the direct answer. Extra context can dilute its overlap.
      const direct = sentences(answer)[0];
      if (repeatsBody(answer)) return [{ quote: question, message: 'Câu trả lời FAQ lặp lại nội dung thân bài' }];
      if (direct && repeatsBody(direct)) return [{ quote: question, message: 'Câu mở đầu của FAQ lặp lại nội dung thân bài' }];
      return [];
    });
  }),
];

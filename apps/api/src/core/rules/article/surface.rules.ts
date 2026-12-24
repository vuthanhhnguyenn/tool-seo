// Code-checked writing rules (spec §7, groups C, D, E, G) plus G-09 and G-16.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import {
  containsPhrase,
  findPhrase,
  nfc,
  sentences,
  words,
} from '../text/normalize';
import { fullText, liveLinks, paragraphs } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

const MAX_QUOTE_WORDS = 20;
const MIN_INTERNAL_LINKS = 3;
const SALES_PER_1000 = 4;

const bare = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/g, 'd')
    .trim();
const GENERIC_ANCHORS = [
  'tại đây',
  'xem thêm',
  'click',
  'bấm vào đây',
  'link',
  'ở đây',
].map(bare);

/** The sentence around a character index of the NFC text, cut to 20 words. */
function quoteAt(text: string, index: number): string {
  const t = nfc(text);
  const start =
    Math.max(t.lastIndexOf('.', index - 1), t.lastIndexOf('\n', index - 1)) + 1;
  const endDot = t.slice(index).search(/[.!?\n]/);
  const sentence = t
    .slice(start, endDot < 0 ? undefined : index + endDot + 1)
    .trim();
  return sentence.split(/\s+/).slice(0, MAX_QUOTE_WORDS).join(' ');
}

const short = (s: string) =>
  s.trim().split(/\s+/).slice(0, MAX_QUOTE_WORDS).join(' ');

type Check = (
  i: ArticleCheckInput,
  cfg: RuleConfig,
  text: string,
) => { quote?: string; message: string }[];

const rule = (
  id: string,
  level: Level,
  check: Check,
): Rule<ArticleCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg, fullText(i.draft)).map((f) => ({ ruleId: id, level, ...f })),
});

/** One finding per listed phrase found in the text. */
const phraseRule = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
) =>
  rule(id, level, (_i, cfg, text) =>
    pick(cfg).flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((idx) => ({
          quote: quoteAt(text, idx),
          message: `${message}: "${p}"`,
        })),
    ),
  );

/** Openers of the one lead-in sentence the intro may end with ("Bài viết dưới đây, Hupuna đi qua…"). */
const LEAD_IN =
  /^(?:(?:trong )?bài viết (?:này|dưới đây|sau đây)|dưới đây(?: là)?|sau đây(?: là)?)/iu;

/**
 * The text without that opener, so rules about talking about the article skip it once.
 * The rest of the sentence is still checked. Intro paragraphs come first in the full text.
 */
function withoutLeadIn(i: ArticleCheckInput, text: string): string {
  const lead = sentences(i.draft.intro).at(-1) ?? '';
  const opener = LEAD_IN.exec(lead)?.[0];
  return opener ? nfc(text).replace(lead, lead.slice(opener.length)) : text;
}

const PICTO = /[\p{Extended_Pictographic}✅✔✓★☆➤➜→⇒•◆■]/u;
const SELF = ['chúng tôi', 'chúng mình', 'quý khách', 'các bạn'];
const FILLER_HEDGES = ['có thể nói rằng', 'trên thực tế', 'khá'];
const SOFT_HEDGES = ['có thể', 'thường', 'tương đối'];

function countLayeredHedges(sentence: string): number {
  let working = sentence;
  let fillerHits = 0;
  for (const h of FILLER_HEDGES) {
    const matches = findPhrase(working, h);
    if (matches.length > 0) {
      fillerHits += matches.length;
      // Avoid double-counting "có thể" inside "có thể nói rằng"
      if (h === 'có thể nói rằng') {
        working = nfc(working).replace(/có thể nói rằng/giu, ' ');
      }
    }
  }
  let softHits = 0;
  for (const h of SOFT_HEDGES) {
    softHits += findPhrase(working, h).length;
  }
  const total = fillerHits + softHits;
  if (total >= 3 || (fillerHits >= 1 && total >= 2)) return total;
  return 0;
}

function sentenceStarts(text: string): string[] {
  return sentences(text).map((s) => s.toLowerCase());
}

export const surfaceRules: Rule<ArticleCheckInput>[] = [
  rule('WR-04', 'W', (_i, _c, text) => {
    const out: { quote?: string; message: string }[] = [];
    const m = PICTO.exec(text);
    if (m)
      out.push({
        quote: quoteAt(text, m.index),
        message: 'Có emoji hoặc ký hiệu trang trí',
      });
    const line = /^\s*[-_*=]{3,}\s*$/m.exec(text);
    if (line) out.push({ quote: line[0].trim(), message: 'Có đường kẻ ngang' });
    return out;
  }),
  rule('WR-05', 'W', (i, cfg, full) => {
    const text = withoutLeadIn(i, full);
    return cfg.selfReference.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((idx) => ({
          quote: quoteAt(text, idx),
          message: `Câu nói về chính bài viết hoặc phần thừa: "${p}"`,
        })),
    );
  }),
  rule('WR-06', 'W', (i, _c, text) => {
    const out: { quote?: string; message: string }[] = [];
    for (const p of paragraphs(i.draft)) {
      // Each item of a list is read on its own; only the crowded line is shown.
      const crowded = p
        .split('\n')
        .find(
          (line) => (line.match(/\*\*[^*]+\*\*|<strong>/g) ?? []).length > 1,
        );
      if (crowded)
        out.push({
          quote: short(crowded),
          message: 'In đậm quá 1 cụm trong đoạn',
        });
    }
    const labelled = text.match(/^\s*[-*]\s+\*\*[^*]+\*\*\s*:/gm) ?? [];
    if (labelled.length >= 2)
      out.push({
        quote: short(labelled[0] ?? ''),
        message: 'Gạch đầu dòng mở bằng nhãn in đậm',
      });
    return out;
  }),
  rule('WR-08', 'W', (i, cfg, full) => {
    const text = withoutLeadIn(i, full);
    const out = cfg.banned.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((idx) => ({
          quote: quoteAt(text, idx),
          message: `Cụm sáo rỗng: "${p}"`,
        })),
    );
    const first = paragraphs(i.draft)[0] ?? '';
    for (const p of cfg.openingOnly) {
      if (nfc(first).toLowerCase().startsWith(nfc(p).toLowerCase()))
        out.push({ quote: short(first), message: `Mở bài sáo: "${p}"` });
    }
    return out;
  }),
  rule('WR-09', 'W', (_i, _c, text) => {
    const m = /—|(?<!\d\s?)–|–(?!\s?\d)|(?<=\p{L}) - (?=\p{L})/u.exec(text);
    return m
      ? [
          {
            quote: quoteAt(text, m.index),
            message: 'Gạch ngang dùng để chêm ý',
          },
        ]
      : [];
  }),
  rule('WR-10', 'W', (_i, cfg, text) => {
    const sales = new Set(cfg.salesPhrases);
    const hits = cfg.contrasts
      .filter((p) => !sales.has(p))
      .flatMap((p) => findPhrase(text, p));
    return hits.length > 2
      ? [
          {
            quote: quoteAt(text, Math.max(...hits)),
            message: `Cấu trúc đối lập dùng ${hits.length} lần, tối đa 2`,
          },
        ]
      : [];
  }),
  rule('WR-14', 'W', (_i, cfg, text) => {
    const idioms = cfg.superlativeIdioms.flatMap((idiom) =>
      findPhrase(text, idiom).map((start) => ({
        start,
        end: start + idiom.length,
      })),
    );
    return cfg.superlatives
      .filter((p) => !cfg.salesPhrases.includes(p))
      .flatMap((p) =>
        findPhrase(text, p)
          .filter(
            (idx) =>
              !idioms.some(
                ({ start, end }) => start <= idx && idx + p.length <= end,
              ),
          )
          .slice(0, 1)
          .map((idx) => ({
            quote: quoteAt(text, idx),
            message: `Từ tuyệt đối không có chứng minh: "${p}"`,
          })),
      );
  }),
  rule('WR-16', 'W', (_i, _c, text) =>
    SELF.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((idx) => ({
          quote: quoteAt(text, idx),
          message: `Sai xưng hô "${p}": xưng Hupuna, gọi bạn`,
        })),
    ),
  ),
  // Exact placement is editorial guidance. A natural close may use a synonym.
  rule('WR-17', 'W', (i, _c, text) => {
    const out: { message: string }[] = [];
    if (
      !containsPhrase(words(text).slice(0, 100).join(' '), i.draft.focusKeyword)
    )
      out.push({ message: 'Cân nhắc nêu từ khóa chính trong 100 từ đầu.' });
    const last = paragraphs(i.draft).at(-1) ?? '';
    if (!containsPhrase(last, i.draft.focusKeyword))
      out.push({
        message: 'Có thể nhắc lại từ khóa chính ở đoạn cuối nếu phù hợp.',
      });
    return out;
  }),
  rule('WR-23', 'W', (i) => {
    const out: { quote?: string; message: string }[] = [];
    for (const block of paragraphs(i.draft)) {
      // A table row is not a sentence.
      const p = block.replace(/^\s*\|.*$/gm, '').trim();
      const ss = sentences(p);
      const lines = p.split(/\r?\n/).filter((l) => l.trim());
      const list =
        lines.length > 1 &&
        lines.every((l) => /^\s*(?:[-*]|\d+[.)])\s/.test(l));
      const count = list
        ? Math.max(...lines.map((l) => sentences(l).length))
        : ss.length;
      if (count > 4)
        out.push({
          quote: short(p),
          message: `Đoạn có ${count} câu, tối đa 4`,
        });
      for (const s of ss)
        if (words(s).length > 35)
          out.push({ quote: short(s), message: 'Câu dài quá 35 từ' });
    }
    return out;
  }),
  // Sales voice is allowed like Hupuna's top pages, up to 4 per 1,000 words.
  rule('WR-74', 'W', (_i, cfg, text) => {
    const count = words(text).length;
    if (count < 300) return [];
    const hits = cfg.salesPhrases
      .flatMap((p) => findPhrase(text, p))
      .sort((a, b) => a - b);
    const density = (hits.length * 1000) / count;
    if (density <= SALES_PER_1000) return [];
    const over =
      hits[
        Math.min(hits.length - 1, Math.floor((SALES_PER_1000 * count) / 1000))
      ];
    return [
      {
        quote: quoteAt(text, over),
        message: `Giọng bán hàng dày: ${density.toFixed(1)} lần/1.000 từ, tối đa ${SALES_PER_1000}`,
      },
    ];
  }),
  phraseRule('WR-27', 'W', (c) => c.vagueAuthority, 'Viện dẫn mơ hồ'),
  rule('WR-31', 'W', (_i, _c, text) => {
    const m =
      /(?<![@\w.-])(?:https?:\/\/|www\.|[\w.-]+\.(?:vn|com|net|org)\b)[^\s<>]*/i.exec(
        text,
      );
    return m
      ? [
          {
            quote: m[0].replace(/[.,;:!?)]+$/, ''),
            message:
              'Cân nhắc gắn đường dẫn vào cụm từ mô tả nội dung trang đích.',
          },
        ]
      : [];
  }),
  rule('WR-34', 'W', (_i, cfg, text) => {
    const starts = sentenceStarts(text);
    const conn = cfg.connectors.map((c) => nfc(c).toLowerCase());
    const opener = (s: string) =>
      conn.find((c) => s.startsWith(c + ',') || s.startsWith(c + ' '));
    const out: { quote?: string; message: string }[] = [];
    for (const c of conn) {
      const n = starts.filter((s) => opener(s) === c).length;
      if (n > 1)
        out.push({
          quote: short(starts.find((s) => opener(s) === c) ?? ''),
          message: `Từ nối "${c}" mở câu ${n} lần, tối đa 1`,
        });
    }
    for (let idx = 1; idx < starts.length; idx++) {
      if (opener(starts[idx]) && opener(starts[idx - 1]))
        out.push({
          quote: short(starts[idx]),
          message: 'Hai câu liền nhau cùng mở bằng từ nối',
        });
    }
    return out;
  }),
  phraseRule(
    'WR-35',
    'W',
    (c) => c.structures.filter((s) => s !== 'từ a đến z'),
    'Né "là/có" bằng cụm dài',
  ),
  phraseRule('WR-38', 'W', () => ['từ a đến z'], 'Khoảng giả'),
  phraseRule('WR-41', 'W', (c) => c.chatbot, 'Dư âm chatbot'),
  phraseRule('WR-45', 'W', (c) => c.philosophy, 'Câu triết lý giả'),
  phraseRule('WR-48', 'W', (c) => c.inflation, 'Phóng đại ý nghĩa'),
  rule('WR-49', 'W', (i) =>
    i.draft.sections.flatMap((s) =>
      (i.draft.secondary[s.heading] ?? [])
        .filter((k) => !containsPhrase(s.text, k))
        .map((k) => ({
          message: `Mục "${s.heading}" thiếu từ khóa phụ "${k}"`,
        })),
    ),
  ),
  // Density split out of WR-17: advice, never a block (spec §7). Counted like Rank Math: whole phrases per 100 words.
  rule('WR-65', 'W', (i, _c, text) => {
    const kw = words(i.draft.focusKeyword).length;
    if (kw < 3) return [];
    const prose = text
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('|'))
      .join('\n');
    const all = words(prose);
    if (!all.length) return [];
    const occ = findPhrase(prose, i.draft.focusKeyword).length;
    const density = (occ * 100) / all.length;
    return density < 0.5 || density > 1.5
      ? [
          {
            message: `Mật độ từ khóa ${density.toFixed(2).replace('.', ',')}% (${occ} lần), nên 0,5–1,5%, tức ${Math.ceil(all.length * 0.005)}–${Math.floor(all.length * 0.015)} lần`,
          },
        ]
      : [];
  }),
  rule('WR-69', 'W', (i) => {
    const n = liveLinks(i.draft, i.links ?? []).filter(
      (l) => l.kind === 'internal',
    ).length;
    return n < MIN_INTERNAL_LINKS
      ? [
          {
            message: `Mới có ${n} link nội bộ, nên có ít nhất ${MIN_INTERNAL_LINKS}`,
          },
        ]
      : [];
  }),
  rule('WR-70', 'W', (i) => {
    const seen = new Set<string>();
    return liveLinks(i.draft, i.links ?? []).flatMap((l) => {
      if (!seen.has(l.url)) {
        seen.add(l.url);
        return [];
      }
      return [
        {
          quote: l.anchor,
          message: `Link ${l.url} đã dùng ở chỗ khác trong bài`,
        },
      ];
    });
  }),
  rule('WR-71', 'W', (i) =>
    liveLinks(i.draft, i.links ?? [])
      .filter((l) => GENERIC_ANCHORS.includes(bare(l.anchor)))
      .map((l) => ({
        quote: l.anchor,
        message: `Anchor "${l.anchor}" không nói trang đích là gì, đổi thành tên trang hoặc chủ đề`,
      })),
  ),
  rule('WR-73', 'W', (_i, _c, text) =>
    sentences(text).flatMap((s) => {
      const count = countLayeredHedges(s);
      return count > 0
        ? [
            {
              quote: short(s),
              message: `Câu rào đón chồng lớp (${count} cụm), nên giữ tối đa một mức chắc chắn`,
            },
          ]
        : [];
    }),
  ),
  rule('G-09', 'H', (_i, cfg, text) =>
    cfg.competitors.flatMap((n) =>
      findPhrase(text, n)
        .slice(0, 1)
        .map((idx) => ({
          quote: quoteAt(text, idx),
          message: `Có tên đối thủ "${n}"`,
        })),
    ),
  ),
  rule('G-16', 'H', (i, _c, text) => {
    const m = /(?:\+84|\b0)(?:[\s.]?\d){9,10}\b|[\w.+-]+@[\w-]+\.[\w.]+/u.exec(
      text,
    );
    // The company's own contact channels are allowed when the facts carry them.
    return m && !containsPhrase(i.facts, m[0])
      ? [
          {
            quote: quoteAt(text, m.index),
            message: 'Có số điện thoại hoặc email',
          },
        ]
      : [];
  }),
];

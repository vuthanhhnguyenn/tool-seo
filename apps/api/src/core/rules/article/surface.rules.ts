// Code-checked writing rules (spec §8, bước 11, groups C, D, E, G) plus G-09 and G-16.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import {
  containsPhrase,
  findPhrase,
  nfc,
  sentences,
  words,
} from '../text/normalize';
import { type ArticleDraft, fullText, paragraphs } from './article.type';

const MAX_QUOTE_WORDS = 20;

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
  a: ArticleDraft,
  cfg: RuleConfig,
  text: string,
) => { quote?: string; message: string }[];

const rule = (id: string, level: Level, check: Check): Rule<ArticleDraft> => ({
  id,
  level,
  enforce: ['C'],
  check: (a, cfg): Finding[] =>
    check(a, cfg, fullText(a)).map((f) => ({ ruleId: id, level, ...f })),
});

/** One finding per listed phrase found in the text. */
const phraseRule = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
) =>
  rule(id, level, (_a, cfg, text) =>
    pick(cfg).flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((i) => ({
          quote: quoteAt(text, i),
          message: `${message}: "${p}"`,
        })),
    ),
  );

const PICTO = /[\p{Extended_Pictographic}✅✔✓★☆➤➜→⇒•◆■]/u;
const SELF = ['chúng tôi', 'chúng mình', 'quý khách', 'các bạn'];

function sentenceStarts(text: string): string[] {
  return sentences(text).map((s) => s.toLowerCase());
}

export const surfaceRules: Rule<ArticleDraft>[] = [
  rule('WR-04', 'H', (_a, _c, text) => {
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
  phraseRule(
    'WR-05',
    'H',
    (c) => c.selfReference,
    'Câu nói về chính bài viết hoặc phần thừa',
  ),
  rule('WR-06', 'B', (_a, _c, text) => {
    const out: { quote?: string; message: string }[] = [];
    for (const p of paragraphs(_a)) {
      if ((p.match(/\*\*[^*]+\*\*|<strong>/g) ?? []).length > 1)
        out.push({ quote: short(p), message: 'In đậm quá 1 cụm trong đoạn' });
    }
    const labelled = text.match(/^\s*[-*]\s+\*\*[^*]+\*\*\s*:/gm) ?? [];
    if (labelled.length >= 2)
      out.push({
        quote: short(labelled[0] ?? ''),
        message: 'Gạch đầu dòng mở bằng nhãn in đậm',
      });
    return out;
  }),
  rule('WR-08', 'B', (a, cfg, text) => {
    const out = cfg.banned.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((i) => ({
          quote: quoteAt(text, i),
          message: `Cụm sáo rỗng: "${p}"`,
        })),
    );
    const first = paragraphs(a)[0] ?? '';
    for (const p of cfg.openingOnly) {
      if (nfc(first).toLowerCase().startsWith(nfc(p).toLowerCase()))
        out.push({ quote: short(first), message: `Mở bài sáo: "${p}"` });
    }
    return out;
  }),
  rule('WR-09', 'B', (_a, _c, text) => {
    const m = /[—–]|(?<=\p{L}) - (?=\p{L})/u.exec(text);
    return m
      ? [
          {
            quote: quoteAt(text, m.index),
            message: 'Gạch ngang dùng để chêm ý',
          },
        ]
      : [];
  }),
  rule('WR-10', 'B', (_a, cfg, text) => {
    const hits = cfg.contrasts.flatMap((p) => findPhrase(text, p));
    return hits.length > 1
      ? [
          {
            quote: quoteAt(text, Math.max(...hits)),
            message: `Cấu trúc đối lập dùng ${hits.length} lần, tối đa 1`,
          },
        ]
      : [];
  }),
  rule('WR-13', 'B', (_a, _c, text) => {
    const lens = sentences(text).map((s) => words(s).length);
    for (let i = 0; i + 4 <= lens.length; i++) {
      const win = lens.slice(i, i + 4);
      const mean = win.reduce((x, y) => x + y, 0) / 4;
      if (win.every((l) => Math.abs(l - mean) <= mean * 0.2)) {
        return [
          {
            quote: short(sentences(text)[i]),
            message: '4 câu liền nhau dài gần bằng nhau',
          },
        ];
      }
    }
    return [];
  }),
  rule('WR-14', 'H', (_a, cfg, text) => {
    const out = cfg.superlatives.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((i) => ({
          quote: quoteAt(text, i),
          message: `Từ tuyệt đối không có chứng minh: "${p}"`,
        })),
    );
    const t = nfc(text).toLowerCase();
    for (const i of findPhrase(t, 'nhất')) {
      const window = t.slice(Math.max(0, i - 12), i + 16);
      if (cfg.superlativeAllow.some((ok) => containsPhrase(window, ok)))
        continue;
      if (
        cfg.superlatives.some(
          (p) => p.includes('nhất') && containsPhrase(window, p),
        )
      )
        continue;
      out.push({
        quote: quoteAt(text, i),
        message: 'Dạng so sánh nhất không có chứng minh',
      });
    }
    return out;
  }),
  rule('WR-16', 'B', (_a, _c, text) =>
    SELF.flatMap((p) =>
      findPhrase(text, p)
        .slice(0, 1)
        .map((i) => ({
          quote: quoteAt(text, i),
          message: `Sai xưng hô "${p}": xưng Hupuna, gọi bạn`,
        })),
    ),
  ),
  rule('WR-17', 'B', (a, _c, text) => {
    const all = words(text);
    const kw = words(a.focusKeyword).length;
    const occ = findPhrase(text, a.focusKeyword).length;
    const out: { message: string }[] = [];
    if (!containsPhrase(all.slice(0, 100).join(' '), a.focusKeyword))
      out.push({ message: 'Từ khóa chính không có trong 100 từ đầu' });
    const last = paragraphs(a).at(-1) ?? '';
    if (!containsPhrase(last, a.focusKeyword))
      out.push({ message: 'Từ khóa chính không có trong đoạn cuối' });
    const density = all.length ? (occ * kw * 100) / all.length : 0;
    if (density < 0.5 || density > 1.5)
      out.push({
        message: `Mật độ từ khóa ${density.toFixed(2)}%, cần 0.5–1.5%`,
      });
    return out;
  }),
  rule('WR-23', 'B', (a) => {
    const out: { quote?: string; message: string }[] = [];
    for (const p of paragraphs(a)) {
      const ss = sentences(p);
      if (ss.length > 4)
        out.push({
          quote: short(p),
          message: `Đoạn có ${ss.length} câu, tối đa 4`,
        });
      for (const s of ss)
        if (words(s).length > 35)
          out.push({ quote: short(s), message: 'Câu dài quá 35 từ' });
    }
    return out;
  }),
  phraseRule('WR-27', 'B', (c) => c.vagueAuthority, 'Viện dẫn mơ hồ'),
  rule('WR-31', 'H', (_a, _c, text) => {
    const m = /https?:\/\/|www\.|\b[\w-]+\.(?:vn|com|net|org)\b/i.exec(text);
    return m
      ? [
          {
            quote: quoteAt(text, m.index),
            message: 'Có link hoặc URL trong thân bài',
          },
        ]
      : [];
  }),
  rule('WR-34', 'B', (_a, cfg, text) => {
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
    for (let i = 1; i < starts.length; i++) {
      if (opener(starts[i]) && opener(starts[i - 1]))
        out.push({
          quote: short(starts[i]),
          message: 'Hai câu liền nhau cùng mở bằng từ nối',
        });
    }
    return out;
  }),
  phraseRule(
    'WR-35',
    'B',
    (c) => c.structures.filter((s) => s !== 'từ a đến z'),
    'Né "là/có" bằng cụm dài',
  ),
  phraseRule('WR-38', 'B', () => ['từ a đến z'], 'Khoảng giả'),
  rule('WR-39', 'B', (_a, _c, text) => {
    const firsts = sentences(text).map((s) => words(s)[0]?.toLowerCase() ?? '');
    for (let i = 2; i < firsts.length; i++) {
      if (
        firsts[i] &&
        firsts[i] === firsts[i - 1] &&
        firsts[i] === firsts[i - 2]
      ) {
        return [
          {
            quote: short(sentences(text)[i]),
            message: `3 câu liền nhau cùng mở bằng "${firsts[i]}"`,
          },
        ];
      }
    }
    return [];
  }),
  phraseRule('WR-41', 'H', (c) => c.chatbot, 'Dư âm chatbot'),
  phraseRule('WR-45', 'B', (c) => c.philosophy, 'Câu triết lý giả'),
  phraseRule('WR-48', 'B', (c) => c.inflation, 'Phóng đại ý nghĩa'),
  rule('WR-49', 'B', (a) =>
    a.sections.flatMap((s) =>
      (a.secondary[s.heading] ?? [])
        .filter((k) => !containsPhrase(s.text, k))
        .map((k) => ({
          message: `Mục "${s.heading}" thiếu từ khóa phụ "${k}"`,
        })),
    ),
  ),
  rule('WR-50', 'B', (a) => {
    const kws = [a.focusKeyword, ...Object.values(a.secondary).flat()];
    return paragraphs(a).flatMap((p) =>
      kws
        .filter((k) => findPhrase(p, k).length > 2)
        .map((k) => ({
          quote: short(p),
          message: `"${k}" lặp quá 2 lần trong một đoạn`,
        })),
    );
  }),
  rule('G-09', 'H', (_a, cfg, text) =>
    cfg.competitors.flatMap((n) =>
      findPhrase(text, n)
        .slice(0, 1)
        .map((i) => ({
          quote: quoteAt(text, i),
          message: `Có tên đối thủ "${n}"`,
        })),
    ),
  ),
  rule('G-16', 'H', (_a, _c, text) => {
    const m = /(?:\+84|\b0)(?:[\s.]?\d){9,10}\b|[\w.+-]+@[\w-]+\.[\w.]+/u.exec(
      text,
    );
    return m
      ? [
          {
            quote: quoteAt(text, m.index),
            message: 'Có số điện thoại hoặc email',
          },
        ]
      : [];
  }),
];

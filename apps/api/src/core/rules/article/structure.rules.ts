// Structure rules of a written article against its approved outline (spec §7).
import type { DraftLink } from '@seo/shared';
import type { Finding, Level, Rule } from '../engine/types';
import type { Outline } from '../outline/outline.type';
import { deaccent } from '../text/deaccent';
import {
  containsPhrase,
  findPhrase,
  nfc,
  sentences,
  words,
} from '../text/normalize';
import {
  type ArticleDraft,
  fullText,
  paragraphs,
  partSentences,
} from './article.type';

export type ArticleCheckInput = {
  draft: ArticleDraft;
  /** present when the caller has an approved outline (WR-01, WR-03) */
  outline?: Outline;
  /** "Thông tin của Hupuna cho bài này" plus company info; the only allowed level-3 facts. */
  facts: string;
  /** The reference catalog text of the article's product group. */
  catalogText: string;
  /** The terms assigned to each draft section, aligned by index (WR-64). */
  terms: string[][];
  /** The article's long-tail keywords (WR-50). */
  longTail: string[];
  competitorTexts: string[];
  readingText?: string;
  /** Links picked for the article, kept beside the text (WR-69 to WR-71). */
  links?: DraftLink[];
  faq?: { question: string; answer: string }[];
};

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  level: Level,
  check: (i: ArticleCheckInput) => Out[],
): Rule<ArticleCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i): Finding[] => check(i).map((f) => ({ ruleId: id, level, ...f })),
});

const norm = (s: string) => nfc(s).trim().toLowerCase().replace(/\s+/g, ' ');
const short = (s: string) => s.trim().split(/\s+/).slice(0, 20).join(' ');
// Short shared phrases often describe the same product size or packing method.
const SHINGLE = 16;
const ANSWER_MIN = 10;
const ANSWER_MAX = 90;
const CAPSULE_MIN = 25;
const CAPSULE_MAX = 90;
const VAGUE_MIN_WORDS = 60;
const VAGUE_OPENERS = [
  'nó',
  'điều này',
  'loại này',
  'cách này',
  'việc này',
  'những điều này',
];

function* shingles(text: string) {
  const tokens = [...text.matchAll(/\S+/gu)].filter((m) =>
    /[\p{L}\p{N}]/u.test(m[0]),
  );
  const normalized = tokens.map((m) => words(m[0])[0].toLowerCase());
  for (let i = 0; i + SHINGLE <= tokens.length; i++) {
    const last = tokens[i + SHINGLE - 1];
    yield {
      key: normalized.slice(i, i + SHINGLE).join(' '),
      start: tokens[i].index,
      end: last.index + last[0].length,
    };
  }
}

/** Deaccented word trigrams of a sentence, for the near-duplicate check (WR-63). */
function trigrams(s: string): Set<string> {
  const w = words(s).map((x) => deaccent(x));
  const out = new Set<string>();
  for (let i = 0; i + 3 <= w.length; i++) out.add(w.slice(i, i + 3).join(' '));
  return out;
}

export const structureRules: Rule<ArticleCheckInput>[] = [
  rule('WR-01', 'H', ({ draft, outline }) => {
    if (!outline) return [];
    const a = draft.sections.map((s) => `${s.level}|${norm(s.heading)}`);
    const b = outline.sections.map((s) => `${s.level}|${norm(s.heading)}`);
    if (a.length === b.length && a.every((x, i) => x === b[i])) return [];
    const i = a.findIndex((x, k) => x !== b[k]);
    const at = i < 0 ? a.length : i;
    return [
      {
        quote: draft.sections[at]?.heading ?? outline.sections[at]?.heading,
        message: 'Heading lệch dàn ý đã duyệt (tên, cấp hoặc thứ tự)',
      },
    ];
  }),
  rule('WR-03', 'W', ({ draft, outline }) => {
    if (!outline) return [];
    return draft.sections.flatMap((s) => {
      const planned = outline.sections.find(
        (o) => norm(o.heading) === norm(s.heading),
      );
      if (!planned) return [];
      const n = words(s.text).length;
      const lo = planned.targetWords * 0.6;
      const hi = planned.targetWords * 1.4;
      return n < lo || n > hi
        ? [
            {
              quote: s.heading,
              message: `Mục dài ${n} từ, dự kiến ${planned.targetWords} (±40%)`,
            },
          ]
        : [];
    });
  }),
  rule('WR-18', 'H', ({ draft, competitorTexts }) => {
    const theirs = new Set<string>();
    for (const text of competitorTexts)
      for (const sh of shingles(text)) theirs.add(sh.key);
    if (!theirs.size) return [];
    for (const s of [{ text: draft.intro }, ...draft.sections])
      for (const sh of shingles(s.text))
        if (theirs.has(sh.key))
          return [
            {
              quote: s.text.slice(sh.start, sh.end),
              message:
                'Trùng ít nhất 16 từ liên tiếp với bài đối thủ. Hãy kiểm tra đoạn này.',
            },
          ];
    return [];
  }),
  rule('WR-24', 'H', ({ draft, faq }) =>
    [
      draft.intro,
      ...draft.sections.map((s) => s.text),
      ...(faq ?? []).map((f) => f.answer),
    ]
      .flatMap((t) => [...t.matchAll(/\[CẦN BỔ SUNG[^\]\n]*(?:\]|$)/gm)])
      .map((m) => ({
        quote: m[0],
        message: 'Còn thông tin cần bổ sung trước khi duyệt.',
      })),
  ),
  rule('WR-32', 'W', ({ draft }) =>
    draft.sections.flatMap((s) => {
      const first = sentences(s.text)[0] ?? '';
      const fw = words(first).map((w) => w.toLowerCase());
      const hw = new Set(words(s.heading).map((w) => w.toLowerCase()));
      const overlap = fw.length
        ? fw.filter((w) => hw.has(w)).length / fw.length
        : 0;
      return norm(first.replace(/[.!?…]+$/, '')) === norm(s.heading) ||
        overlap >= 0.8
        ? [{ quote: short(first), message: 'Câu đầu mục lặp lại heading' }]
        : [];
    }),
  ),
  rule('WR-63', 'W', ({ draft }) => {
    const all = partSentences(draft);
    const grams = all.map((s) => trigrams(s.text));
    const out: Out[] = [];
    for (let i = 1; i < all.length; i++) {
      for (let j = 0; j < i; j++) {
        if (all[j].heading === all[i].heading) continue;
        const a = grams[i];
        const b = grams[j];
        if (a.size < 3 || b.size < 3) continue;
        let shared = 0;
        for (const g of a) if (b.has(g)) shared++;
        if (shared / Math.min(a.size, b.size) >= 0.6) {
          out.push({
            quote: short(all[i].text),
            message: `Câu giống câu ở mục "${all[j].heading}"`,
          });
          break;
        }
      }
    }
    return out;
  }),
  // WR-66: a section opens with a short answer block, not a long run-up (ibangtam, 2026-12-10).
  rule('WR-66', 'W', ({ draft }) =>
    draft.sections.flatMap((s) => {
      if (/^\s*\|/m.test(s.text)) return [];
      const first =
        s.text
          .split(/\n\s*\n/)
          .map((p) => p.trim())
          .find(Boolean) ?? '';
      if (!first || /^([-*]|\d+[.)])\s/.test(first)) return [];
      const n = words(first).length;
      return n < ANSWER_MIN || n > ANSWER_MAX
        ? [
            {
              quote: short(first),
              message: `Mục "${s.heading}" mở bằng đoạn ${n} từ, nên ${ANSWER_MIN}–${ANSWER_MAX} từ trả lời thẳng`,
            },
          ]
        : [];
    }),
  ),
  // WR-72 checks the first paragraph only, even for multi-paragraph intros.
  rule('WR-72', 'W', ({ draft }) => {
    const first =
      draft.intro
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .find(Boolean) ?? '';
    const n = words(first).length;
    return first && (n < CAPSULE_MIN || n > CAPSULE_MAX)
      ? [
          {
            quote: short(first),
            message: `Đoạn mở đầu dài ${n} từ, nên ${CAPSULE_MIN}–${CAPSULE_MAX} từ và trả lời thẳng câu hỏi tìm kiếm`,
          },
        ]
      : [];
  }),
  // WR-67: a paragraph is readable on its own, so it never opens with "Nó", "Điều này"...
  rule('WR-67', 'W', ({ draft }) =>
    paragraphs(draft).flatMap((p) => {
      const low = nfc(p).toLowerCase();
      const hit = VAGUE_OPENERS.find((v) => low.startsWith(`${v} `));
      return hit
        ? [
            {
              quote: short(p),
              message: `Đoạn mở bằng "${hit}", hãy gọi lại vật bằng tên`,
            },
          ]
        : [];
    }),
  ),
  // WR-68: a long paragraph with no number, acronym, proper name or example says nothing concrete.
  rule('WR-68', 'W', ({ draft }) => {
    const parts = [{ heading: '', text: draft.intro }, ...draft.sections];
    const prose = parts.flatMap(({ heading, text }, index) => {
      if (/\b(la gi|cau tao)\b/.test(deaccent(heading))) return [];
      return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean).slice(index === 0 ? 1 : 0);
    });
    return prose.flatMap((p) => {
      if (
        /^\s*(\||[-*]\s|\d+[.)]\s)/.test(p) ||
        words(p).length < VAGUE_MIN_WORDS
      )
        return [];
      const rest = sentences(p)
        .map((s) => words(s).slice(1).join(' '))
        .join(' ');
      return /\d|\p{Lu}/u.test(rest) ||
        /ví dụ|ví như|chẳng hạn|cụ thể là/i.test(p)
        ? []
        : [
            {
              quote: short(p),
              message: 'Đoạn dài mà không có số, tên riêng hay ví dụ nào',
            },
          ];
    });
  }),
  rule('WR-64', 'W', ({ draft, terms }) => {
    const out: Out[] = [];
    draft.sections.forEach((s, i) => {
      const own = (terms[i] ?? []).filter((t) => t.trim());
      if (own.length === 0) return;
      const missing = own.filter((t) => !containsPhrase(s.text, t));
      if (missing.length * 2 > own.length)
        out.push({
          quote: s.heading,
          message: `Mục "${s.heading}" thiếu hơn một nửa cụm liên quan: ${missing
            .map((m) => `"${m}"`)
            .join(', ')}`,
        });
    });
    return out;
  }),
  rule('WR-50', 'W', ({ draft, terms, longTail }) => {
    const kws = [draft.focusKeyword, ...Object.values(draft.secondary).flat()];
    const focus = norm(draft.focusKeyword);
    const extras = [...new Set([...terms.flat(), ...longTail])].filter(
      (k) => k.trim() && !kws.includes(k),
    );
    const prose = paragraphs(draft).map((p) =>
      p.split('\n').filter((line) => !line.trimStart().startsWith('|')).join('\n'),
    ).filter(Boolean);
    const perParagraph = [...kws, ...extras].filter(
      (k) => words(k).length >= (norm(k) === focus ? 3 : 2),
    );
    const out: Out[] = [];
    for (const p of prose)
      for (const k of perParagraph)
        if (findPhrase(p, k).length > 2)
          out.push({
            quote: short(p),
            message: `"${k}" lặp quá 2 lần trong một đoạn`,
          });
    const text = prose.join('\n\n');
    for (const k of extras)
      if ((!focus || (!containsPhrase(k, focus) && !containsPhrase(focus, k))) && findPhrase(text, k).length > 4)
        out.push({ quote: short(k), message: `"${k}" lặp quá 4 lần cả bài` });
    return out;
  }),
];

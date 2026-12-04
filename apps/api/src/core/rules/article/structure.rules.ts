// Code-checked structure and fact rules for a written article against its approved outline.
import type { Finding, Level, Rule } from '../engine/types';
import type { Outline, SourceRecord } from '../outline/outline.type';
import { nfc, normalizeNumbers, sentences, words } from '../text/normalize';
import { type ArticleDraft, parts } from './article.type';

export type ArticleCheckInput = {
  draft: ArticleDraft;
  outline: Outline;
  sources: SourceRecord[];
  competitorTexts: string[];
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
const SHINGLE = 8;

function shingles(text: string): Set<string> {
  const w = words(text).map((x) => x.toLowerCase());
  const out = new Set<string>();
  for (let i = 0; i + SHINGLE <= w.length; i++)
    out.add(w.slice(i, i + SHINGLE).join(' '));
  return out;
}

export const structureRules: Rule<ArticleCheckInput>[] = [
  rule('WR-01', 'H', ({ draft, outline }) => {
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
  rule('WR-02', 'H', ({ draft, outline, sources }) =>
    parts(draft, outline).flatMap((s) => {
      const allowed = new Set(
        s.sourceIds.flatMap((id) =>
          normalizeNumbers(sources.find((x) => x.id === id)?.text ?? ''),
        ),
      );
      return normalizeNumbers(s.text)
        .filter((n) => !allowed.has(n))
        .map((n) => ({
          quote: n,
          message: `Số "${n}" không có trong nguồn được gán cho mục "${s.heading}"`,
        }));
    }),
  ),
  rule('WR-03', 'B', ({ draft, outline }) =>
    draft.sections.flatMap((s) => {
      const planned = outline.sections.find(
        (o) => norm(o.heading) === norm(s.heading),
      );
      if (!planned) return [];
      const n = words(s.text).length;
      const lo = planned.targetWords * 0.75;
      const hi = planned.targetWords * 1.25;
      return n < lo || n > hi
        ? [
            {
              quote: s.heading,
              message: `Mục dài ${n} từ, dự kiến ${planned.targetWords} (±25%)`,
            },
          ]
        : [];
    }),
  ),
  rule('WR-18', 'H', ({ draft, competitorTexts }) => {
    const theirs = new Set(competitorTexts.flatMap((t) => [...shingles(t)]));
    for (const s of [{ text: draft.intro }, ...draft.sections])
      for (const sh of shingles(s.text))
        if (theirs.has(sh))
          return [
            { quote: sh, message: 'Trùng 8 từ liên tiếp với bài đối thủ' },
          ];
    return [];
  }),
  rule('WR-24', 'H', ({ draft }) =>
    [draft.intro, ...draft.sections.map((s) => s.text)]
      .filter((t) => t.includes('[CẦN BỔ SUNG'))
      .map((t) => ({ quote: short(t), message: 'Còn chỗ [CẦN BỔ SUNG]' })),
  ),
  rule('WR-32', 'B', ({ draft }) =>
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
];

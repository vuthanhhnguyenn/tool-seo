// Outline rules that need the results of steps 7-9 (spec §7).
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import { containsPhrase, nfc, words } from '../text/normalize';
import type { OutlineCheckInput } from './outline.type';

type Out = { quote?: string; message: string; level?: Level };
const rule = (
  id: string,
  level: Level,
  check: (i: OutlineCheckInput, cfg: RuleConfig) => Out[],
): Rule<OutlineCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

const key = (s: string) =>
  words(s)
    .map((w) => w.toLowerCase())
    .join(' ');
const PICTO = /[\p{Extended_Pictographic}✅✔✓★☆➤➜→⇒•◆■!]/u;
const YEAR = /\b20\d\d\b/;
const published = (outline: OutlineCheckInput['outline']) => [
  ...outline.titles,
  outline.meta,
  ...outline.sections.map((s) => s.heading),
];

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Words that carry no content when two "phải nói" lines are compared. */
const COMMON = new Set(
  'dùng cho theo hay và của là cần chọn các một những có được để khi với'.split(
    ' ',
  ),
);
const content = (s: string) =>
  new Set(
    words(s)
      .map((w) => w.toLowerCase())
      .filter((w) => !COMMON.has(w)),
  );

/** Two ideas overlap when they share 3 or more content words and half of the shorter one. */
function overlaps(a: string, b: string): boolean {
  const x = content(a);
  const y = content(b);
  const shared = [...x].filter((w) => y.has(w)).length;
  return shared >= 3 && shared >= Math.min(x.size, y.size) / 2;
}

/** Calls to action that fill a meta without telling the reader anything. */
const META_CLICHES = [
  'khám phá ngay',
  'tìm hiểu thêm',
  'click ngay',
  'xem ngay',
  'đọc ngay',
  'bấm vào đây',
];

export const briefRules: Rule<OutlineCheckInput>[] = [
  rule('OL-26', 'W', ({ outline }) =>
    META_CLICHES.filter((p) => containsPhrase(outline.meta, p)).map((p) => ({
      quote: outline.meta,
      message: `Meta dùng câu sáo "${p}"`,
    })),
  ),
  rule('OL-02', 'W', ({ outline }, cfg) =>
    outline.titles.flatMap((t) => {
      const out: Out[] = [];
      const add = (message: string) => out.push({ quote: t, message });
      if (nfc(t) === nfc(t).toUpperCase()) add('Title viết hoa toàn bộ');
      if (PICTO.test(t)) add('Title có emoji, ký hiệu hoặc dấu chấm than');
      if (YEAR.test(t) && !YEAR.test(outline.focusKeyword))
        add('Title ghi năm');
      for (const p of cfg.superlatives)
        if (containsPhrase(t, p)) add(`Title dùng từ tuyệt đối "${p}"`);
      return out;
    }),
  ),
  rule('OL-07', 'W', ({ outline, brief }) => {
    // No competitor run means nothing is mandatory (spec §6.3).
    if (brief.requiredIdeas.length === 0) return [];
    const covered = new Set(outline.sections.flatMap((s) => s.covers ?? []));
    return brief.requiredIdeas
      .filter((i) => !covered.has(i.id))
      .map((i) => ({
        quote: i.text,
        message: `Ý bắt buộc "${i.id}" chưa gán vào mục nào`,
      }));
  }),
  rule('OL-08', 'W', ({ outline }) =>
    outline.sections.some((s) => s.differentiator)
      ? []
      : [{ message: 'Nên có ít nhất 1 mục khác biệt' }],
  ),
  // Advice only: PAA is a hint, the AI picks the questions customers ask (user, 2026-12-10).
  rule('OL-10', 'W', ({ outline }) => {
    const headings = new Set(outline.sections.map((s) => key(s.heading)));
    const out: Out[] = outline.faq
      .filter((q) => headings.has(key(q)))
      .map((q) => ({ quote: q, message: 'Câu FAQ trùng heading của một mục' }));
    if (outline.faq.length < 3 || outline.faq.length > 6)
      out.push({ message: `Có ${outline.faq.length} câu FAQ, nên 3–6` });
    return out;
  }),
  rule('OL-11', 'W', ({ outline, brief }, cfg) =>
    outline.sections.flatMap((s) => {
      const h = key(s.heading);
      if (cfg.genericEndings.some((p) => h === p || h.startsWith(`${p} `)))
        return [{ quote: s.heading, message: 'Mục kết luận chung chung' }];
      if (
        !brief.hasContactChannel &&
        cfg.callToAction.some((p) => containsPhrase(s.heading, p))
      )
        return [
          {
            quote: s.heading,
            message: 'Có lời kêu gọi nhưng chưa có kênh liên hệ',
          },
        ];
      return [];
    }),
  ),
  // Warns only: the length the user chose for the article wins over competitors (writer spec §12).
  rule('OL-16', 'W', ({ outline, brief }) => {
    if (brief.competitorWordCounts.length === 0)
      return [{ message: 'Chưa có độ dài bài đối thủ' }];
    const target = median(brief.competitorWordCounts);
    const total = outline.sections.reduce((n, s) => n + s.targetWords, 0);
    return total < target * 0.8 || total > target * 1.2
      ? [
          {
            message: `Tổng dự kiến ${total} từ, cần ${Math.round(target)} ±20%`,
          },
        ]
      : [];
  }),
  rule('OL-18', 'W', ({ outline }, cfg) =>
    outline.sections
      .filter(
        (s) =>
          cfg.baitHeadings.some((p) => containsPhrase(s.heading, p)) ||
          (/^top \d+/i.test(s.heading.trim()) &&
            (s.mustCover ?? []).length === 0 &&
            (s.needsData ?? []).length === 0),
      )
      .map((s) => ({ quote: s.heading, message: 'Heading mồi' })),
  ),
  rule('OL-20', 'W', ({ outline, brief }) =>
    brief.usedFocusKeywords
      .filter((u) => key(u.keyword) === key(outline.focusKeyword))
      .map((u) => ({
        quote: u.url,
        message: `Từ khóa chính đã dùng ở ${u.url}`,
      })),
  ),
  rule('OL-24', 'W', ({ outline, brief }) => {
    // Advice only: the planner may drop a long-tail that misses the intent (spec §6.3).
    const given = [
      ...outline.sections.map((s) => s.heading),
      ...outline.sections.flatMap((s) => s.secondary),
    ].map(key);
    const top = [...brief.keywordSet.longTail]
      .sort(
        (a, b) =>
          (b.volume ?? 0) - (a.volume ?? 0) ||
          (a.source === 'paa' ? -1 : 1) - (b.source === 'paa' ? -1 : 1),
      )
      .slice(0, 5);
    const missing = top.filter((k) => !given.includes(key(k.keyword)));
    return missing.length
      ? [
          {
            quote: missing.map((m) => m.keyword).join('; '),
            message: `Từ khóa dài chưa giao cho mục nào: ${missing
              .map((m) => `"${m.keyword}"`)
              .join(', ')}`,
          },
        ]
      : [];
  }),
  rule('OL-25', 'W', ({ outline }) =>
    outline.sections.flatMap((a, i) =>
      outline.sections.slice(i + 1).flatMap((b) => {
        const pair = (a.mustCover ?? [])
          .flatMap((x) => (b.mustCover ?? []).map((y) => [x, y] as const))
          .find(([x, y]) => overlaps(x, y));
        return pair
          ? [
              {
                quote: a.heading,
                message: `Mục "${a.heading}" và "${b.heading}" cùng phải nói: "${pair[0]}" / "${pair[1]}". Chỉ để ở một mục`,
              },
            ]
          : [];
      }),
    ),
  ),
  rule('G-01', 'H', ({ outline, facts }, cfg) =>
    published(outline).flatMap((t) =>
      [...cfg.commitments, ...cfg.safetyClaims]
        .filter((p) => containsPhrase(t, p) && !containsPhrase(facts, p))
        .map((p) => ({
          quote: t,
          message: `Cam kết hoặc tuyên bố không có trong "Thông tin của Hupuna cho bài này": "${p}"`,
        })),
    ),
  ),
  rule('G-07', 'H', ({ outline, brief }) => {
    const have = new Set(outline.sections.map((s) => key(s.heading)));
    return brief.lockedHeadings
      .filter((h) => !have.has(key(h)))
      .map((h) => ({ quote: h, message: 'Mất heading người dùng đã sửa' }));
  }),
  rule('G-09', 'H', ({ outline }, cfg) =>
    published(outline).flatMap((t) =>
      cfg.competitors
        .filter((p) => containsPhrase(t, p))
        .map((p) => ({ quote: t, message: `Có tên đối thủ "${p}"` })),
    ),
  ),
  rule('G-14', 'W', ({ outline, brief }) => {
    const given = new Set(brief.secondaryKeywords.map(key));
    const used = outline.sections.flatMap((s) => s.secondary);
    const usedKeys = new Set(used.map(key));
    return [
      ...used
        .filter((k) => !given.has(key(k)))
        .map((k) => ({
          quote: k,
          message: 'Từ khóa phụ không có trong đầu vào',
        })),
      ...brief.secondaryKeywords
        .filter((k) => !usedKeys.has(key(k)))
        .map((k) => ({
          quote: k,
          message: 'Từ khóa phụ chưa được gán cho mục nào',
        })),
    ];
  }),
];

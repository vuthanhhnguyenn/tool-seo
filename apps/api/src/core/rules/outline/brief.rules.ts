// Outline rules that need the results of steps 7-9 (spec §8, bước 10, and §7).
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
const published = ({ outline }: OutlineCheckInput) => [
  ...outline.titles,
  outline.meta,
  ...outline.sections.map((s) => s.heading),
];

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export const briefRules: Rule<OutlineCheckInput>[] = [
  rule('OL-02', 'B', ({ outline }, cfg) =>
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
  rule('OL-07', 'B', ({ outline, brief }) => {
    if (brief.requiredIdeas.length === 0)
      return [
        { level: 'W', message: 'Chưa có ý bắt buộc từ bước đọc đối thủ' },
      ];
    const covered = new Set(outline.sections.flatMap((s) => s.covers ?? []));
    return brief.requiredIdeas
      .filter((i) => !covered.has(i.id))
      .map((i) => ({
        quote: i.text,
        message: `Ý bắt buộc "${i.id}" chưa gắn vào mục nào`,
      }));
  }),
  rule('OL-08', 'B', ({ outline, sources }) => {
    const internal = new Set(
      sources.filter((s) => s.internal).map((s) => s.id),
    );
    const ok = outline.sections.some(
      (s) => s.differentiator && s.sourceIds.some((id) => internal.has(id)),
    );
    return ok
      ? []
      : [{ message: 'Cần ít nhất 1 mục khác biệt có nguồn nội bộ' }];
  }),
  rule('OL-10', 'H', ({ outline, brief }) => {
    const paa = new Set(brief.paa.map(key));
    const out: Out[] = outline.faq
      .filter((q) => !paa.has(key(q)))
      .map((q) => ({ quote: q, message: 'Câu hỏi không có trong PAA đã lấy' }));
    const min = Math.min(3, brief.paa.length);
    if (outline.faq.length < min || outline.faq.length > 6)
      out.push({ message: `Có ${outline.faq.length} câu FAQ, cần ${min}–6` });
    if (brief.paa.length < 3)
      out.push({ level: 'W', message: 'PAA có dưới 3 câu' });
    return out;
  }),
  rule('OL-11', 'B', ({ outline, brief }, cfg) =>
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
      return [{ level: 'W', message: 'Chưa có độ dài bài đối thủ' }];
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
  rule('OL-18', 'B', ({ outline }, cfg) =>
    outline.sections
      .filter(
        (s) =>
          cfg.baitHeadings.some((p) => containsPhrase(s.heading, p)) ||
          (/^top \d+/i.test(s.heading.trim()) && s.sourceIds.length === 0),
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
  rule('G-01', 'H', (i, cfg) => {
    const allowed = i.sources.map((s) => s.text).join('\n');
    return published(i).flatMap((t) =>
      [...cfg.commitments, ...cfg.safetyClaims]
        .filter((p) => containsPhrase(t, p) && !containsPhrase(allowed, p))
        .map((p) => ({
          quote: t,
          message: `Cam kết hoặc tuyên bố không có trong nguồn: "${p}"`,
        })),
    );
  }),
  rule('G-02', 'H', ({ outline, sources }) => {
    const known = new Set(sources.map((s) => s.id));
    return [...new Set(outline.sections.flatMap((s) => s.sourceIds))]
      .filter((id) => !known.has(id))
      .map((id) => ({ quote: id, message: `Nguồn "${id}" không tồn tại` }));
  }),
  rule('G-07', 'B', ({ outline, brief }) => {
    const have = new Set(outline.sections.map((s) => key(s.heading)));
    return brief.lockedHeadings
      .filter((h) => !have.has(key(h)))
      .map((h) => ({ quote: h, message: 'Mất heading người dùng đã sửa' }));
  }),
  rule('G-09', 'H', (i, cfg) =>
    published(i).flatMap((t) =>
      cfg.competitors
        .filter((p) => containsPhrase(t, p))
        .map((p) => ({ quote: t, message: `Có tên đối thủ "${p}"` })),
    ),
  ),
  rule('G-14', 'B', ({ outline, brief }) => {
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

/** Plain text of an outline, for the judge. */
export function outlineText({ outline, brief }: OutlineCheckInput): string {
  return [
    `Intent: ${brief.intent}. Kiểu bài: ${brief.pageType}. Từ khóa chính: ${outline.focusKeyword}`,
    ...outline.titles.map((t) => `Title: ${t}`),
    `Meta: ${outline.meta}`,
    ...outline.sections.map(
      (s) => `H${s.level}: ${s.heading}\nMục tiêu: ${s.goal}`,
    ),
    ...outline.faq.map((q) => `FAQ: ${q}`),
  ].join('\n');
}

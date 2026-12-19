// Editorial SEO targets are suggestions. Content safeguards live in brief.rules.ts.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import { deaccent } from '../text/deaccent';
import { containsPhrase, nfc, words } from '../text/normalize';
import type { Outline } from './outline.type';

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  check: (o: Outline, cfg: RuleConfig) => Out[],
  level: Level = 'W',
): Rule<Outline> => ({
  id,
  level,
  enforce: ['C'],
  check: (o, cfg): Finding[] => check(o, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

const PICTO = /[\p{Extended_Pictographic}✅✔✓★☆➤➜→⇒•◆■]/u;
const BAD_PREFIX = [
  'tìm hiểu về',
  'tổng quan về',
  'những điều cần biết',
  'tất tần tật',
];
const PROPER = ['hupuna', 'việt', 'nam', 'hà', 'nội', 'hải', 'phòng'];
const startsWithKw = (s: string, kw: string) =>
  nfc(s).toLowerCase().startsWith(nfc(kw).toLowerCase());

export const outlineRules: Rule<Outline>[] = [
  rule('OL-28', (o, cfg) => o.sections.flatMap(({ heading, needsData }) => {
    const promise = cfg.promiseWords.find((term) =>
      containsPhrase(deaccent(heading), deaccent(term)) &&
      (needsData ?? []).some((item) => containsPhrase(deaccent(item), deaccent(term))),
    );
    return promise ? [{
      quote: heading,
      message: 'Heading hứa "' + promise + '" nhưng mục này thiếu dữ liệu đó. Đổi heading sang câu hỏi trả lời được.',
    }] : [];
  })),
  rule('OL-29', (o, cfg) => o.sections.flatMap(({ heading, mustCover, terms }) => {
    const normalizedHeading = deaccent(heading);
    const choice = /\bhay\b(?!\s+(?:gặp|mắc|dùng|xảy ra)\b)/iu.test(nfc(heading));
    const comparison = /\b(khac nhau|so sanh)\b/.test(normalizedHeading) || choice ||
      (/\bva\b/.test(normalizedHeading) &&
        /\b(?:loai|kieu|cai|ben|chon) nao\b|\bnao (?:tot|ben|re|phu hop)(?: hon)?\b/.test(normalizedHeading));
    if (!comparison) return [];
    const contents = deaccent([...(mustCover ?? []), ...(terms ?? [])].join('\n'));
    if (cfg.measurableTerms.some((term) => containsPhrase(contents, deaccent(term)))) return [];
    return [{ quote: heading, message: 'Mục so sánh chưa có tiêu chí đo được (sóng, độ dày, tải trọng…)' }];
  })),
  rule('OL-01', (o) =>
    [...new Set(o.titles)].flatMap((title) => {
      const text = title.trim();
      const n = nfc(text).length;
      const tips: string[] = [];
      if (n < 50 || n > 60)
        tips.push(`Tiêu đề có ${n} ký tự, độ dài gợi ý là 50–60 ký tự.`);
      if (!startsWithKw(text, o.focusKeyword))
        tips.push('Có thể đưa từ khóa chính lên đầu nếu câu vẫn tự nhiên.');
      return tips.length ? [{ quote: title, message: tips.join(' ') }] : [];
    }),
  ),
  rule('OL-03', (o) => {
    const tips: string[] = [];
    const n = nfc(o.meta.trim()).length;
    if (n < 120 || n > 160)
      tips.push(`Mô tả có ${n} ký tự, độ dài gợi ý là 120–160 ký tự.`);
    if (!containsPhrase(o.meta, o.focusKeyword))
      tips.push('Cân nhắc thêm từ khóa chính vào mô tả.');
    const cta = ['click ngay', 'xem ngay'].find((p) => containsPhrase(o.meta, p));
    if (cta) tips.push(`Thử thay “${cta}” bằng lợi ích cụ thể của bài.`);
    return tips.length ? [{ message: tips.join(' ') }] : [];
  }),
  rule('OL-04', (o) => {
    const first = o.sections[0];
    if (!first) return [{ message: 'Dàn ý chưa có mục chính.' }];
    return first.level === 3
      ? [{ quote: first.heading, message: 'H3 đầu bài chưa có H2 cấp trên.' }]
      : [];
  }),
  rule('OL-12', (o) =>
    o.sections
      .filter((s) =>
        BAD_PREFIX.some((p) => nfc(s.heading).toLowerCase().startsWith(p)),
      )
      .map((s) => ({ quote: s.heading, message: 'Heading chung chung' })),
  ),
  rule('OL-13', (o) => {
    const out: Out[] = o.sections
      .filter((s) => PICTO.test(s.heading))
      .map((s) => ({
        quote: s.heading,
        message: 'Heading có emoji hoặc ký hiệu',
      }));
    const h2s = o.sections.filter((s) => s.level === 2);
    if (h2s.length >= 3 && h2s.every((s) => containsPhrase(s.heading, o.focusKeyword)))
      out.push({
        message: `Cả ${h2s.length} H2 đều có từ khóa chính, nên để ít nhất một H2 gọi tên khác`,
      });
    return out;
  }),
  rule('OL-14', (o) =>
    o.sections
      .filter(
        (s) =>
          !s.angle?.trim() ||
          (s.mustCover ?? []).length < 2 ||
          s.targetWords <= 0,
      )
      .map((s) => ({
        quote: s.heading,
        message: 'Mục thiếu angle, ý phải nói hoặc độ dài dự kiến',
      })),
  ),
  rule('OL-15', (o) => {
    const seen = new Map<string, number>();
    for (const s of o.sections)
      for (const k of s.secondary)
        seen.set(
          nfc(k).toLowerCase(),
          (seen.get(nfc(k).toLowerCase()) ?? 0) + 1,
        );
    return [...seen]
      .filter(([, n]) => n > 1)
      .map(([k, n]) => ({ quote: k, message: `Từ khóa phụ gán cho ${n} mục` }));
  }),
  rule('OL-17', (o) =>
    o.sections
      .filter((s) =>
        words(s.heading)
          .slice(1)
          .some(
            (w) =>
              /^\p{Lu}/u.test(w) &&
              w !== w.toUpperCase() &&
              !PROPER.includes(w.toLowerCase()),
          ),
      )
      .map((s) => ({
        quote: s.heading,
        message: 'Heading viết hoa từng chữ, cần viết hoa kiểu câu',
      })),
  ),
  rule('OL-19', (o) => {
    const out: Out[] = [];
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(o.slug) || o.slug.length > 60)
      out.push({
        quote: o.slug,
        message: 'Slug sai định dạng hoặc quá 60 ký tự',
      });
    if (!o.slug.includes(deaccent(o.focusKeyword).replace(/\s+/g, '-')))
      out.push({ quote: o.slug, message: 'Slug thiếu từ khóa chính' });
    return out;
  }),
  rule('OL-23', (o) => {
    const pool = o.sections
      .map((s) =>
        [s.heading, ...(s.mustCover ?? []), ...(s.terms ?? [])].join('\n'),
      )
      .join('\n');
    return (o.entities ?? [])
      .filter((e) => e.trim() && !containsPhrase(pool, e))
      .map((e) => ({
        quote: e,
        message:
          'Thực thể chưa nằm trong mustCover, terms hay heading của mục nào',
      }));
  }),
];

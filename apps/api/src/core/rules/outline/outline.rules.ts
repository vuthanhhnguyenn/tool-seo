// Code-checked outline rules (spec §7). Only the onpage checklist blocks at H.
import type { Finding, Level, Rule } from '../engine/types';
import { deaccent } from '../text/deaccent';
import { containsPhrase, nfc, words } from '../text/normalize';
import type { Outline } from './outline.type';

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  check: (o: Outline) => Out[],
  level: Level = 'W',
): Rule<Outline> => ({
  id,
  level,
  enforce: ['C'],
  check: (o): Finding[] => check(o).map((f) => ({ ruleId: id, level, ...f })),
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
  rule(
    'OL-01',
    (o) =>
      o.titles.flatMap((t) => {
        const out: Out[] = [];
        const n = nfc(t).length;
        if (n < 50 || n > 60)
          out.push({ quote: t, message: `Title dài ${n} ký tự, cần 50–60` });
        if (!startsWithKw(t, o.focusKeyword))
          out.push({
            quote: t,
            message: 'Title không mở đầu bằng từ khóa chính',
          });
        return out;
      }),
    'H',
  ),
  rule(
    'OL-03',
    (o) => {
      const out: Out[] = [];
      const n = nfc(o.meta).length;
      if (n < 120 || n > 160)
        out.push({ message: `Meta dài ${n} ký tự, cần 120–160` });
      if (!containsPhrase(o.meta, o.focusKeyword))
        out.push({ message: 'Meta thiếu từ khóa chính' });
      for (const p of ['click ngay', 'xem ngay'])
        if (containsPhrase(o.meta, p))
          out.push({ quote: p, message: `Meta có "${p}"` });
      return out;
    },
    'H',
  ),
  rule('OL-04', (o) => {
    const out: Out[] = [];
    const h2 = o.sections.filter((s) => s.level === 2).length;
    if (h2 < 4 || h2 > 8) out.push({ message: `Có ${h2} H2, cần 4–8` });
    let children = 0;
    let parent = '';
    const flush = () => {
      if (children === 1)
        out.push({
          quote: parent,
          message: 'H2 chỉ có 1 H3, cần từ 2 hoặc bỏ H3',
        });
    };
    for (const s of o.sections) {
      if (s.level === 2) {
        flush();
        parent = s.heading;
        children = 0;
      } else children++;
    }
    flush();
    return out;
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
    const withKw = o.sections.filter(
      (s) => s.level === 2 && containsPhrase(s.heading, o.focusKeyword),
    ).length;
    if (withKw > 2)
      out.push({ message: `Từ khóa chính ở ${withKw} H2, tối đa 2` });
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

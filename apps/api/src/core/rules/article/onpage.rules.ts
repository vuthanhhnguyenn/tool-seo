// Rank Math checks on the written article, and the faults found by reading real drafts (golden/README.md).
import type { Finding, Level, Rule } from '../engine/types';
import { deaccent } from '../text/deaccent';
import { nfc, words } from '../text/normalize';
import { paragraphs } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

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

const MAX_PARAGRAPH_WORDS = 120;
const MAX_SLUG = 75;
/** An idea counts as covered when this share of its content words is in the section. */
const IDEA_SHARE = 0.4;
const MIN_IDEA_WORDS = 4;

// Labels of the writer's work order (apps/writer/writer/draft_service.py, section_packet).
const PACKET_LABEL =
  /^[ \t]*(?:[-*][ \t]+)?\**(?:mục cha|mục con|mục này trả lời|vị trí trong bài|dạng trình bày|ý định của mục này|mục khác biệt|phải nói|viết mục)\**[ \t]*:.*$/gimu;
// Accents stay: without them "phù hợp" would read as "hộp".
const BOX_TOPIC = /(?<!\p{L})(?:hộp|thùng|carton|túi)(?!\p{L})/iu;
const BOX_SIZE = /D\s*[×x]\s*R\s*[×x]\s*C|dài\s*[×x]\s*rộng\s*[×x]\s*cao/iu;
/** An idea that tells the writer what to avoid or where to point is not content to look for. */
const WRITER_NOTE = /^\s*(?:không|chỉ nhắc|dẫn (?:sang|người đọc))(?!\p{L})/iu;
const STOP = new Set(
  'va la cua cho theo voi duoc cac nhung mot khi thi de hay hoac khong co trong tu den nay do phai can nen neu bang rieng'.split(
    ' ',
  ),
);

const short = (s: string) => s.trim().split(/\s+/).slice(0, 20).join(' ');
const chars = (s: string) => [...nfc(s).trim()].length;
const tokens = (s: string) => words(s).map((w) => deaccent(w));
const phraseIndex = (text: string, phrase: string) =>
  ` ${tokens(text.replace(/-/g, ' ')).join(' ')} `.indexOf(
    ` ${tokens(phrase).join(' ')} `,
  );
const contentWords = (s: string) => [
  ...new Set(tokens(s).filter((w) => w.length > 1 && !STOP.has(w))),
];

export const onpageRules: Rule<ArticleCheckInput>[] = [
  rule('WR-87', 'H', ({ draft, faq }) =>
    [
      draft.intro,
      ...draft.sections.map((s) => s.text),
      ...(faq ?? []).map((f) => f.answer),
    ]
      .flatMap((t) => [...nfc(t).matchAll(PACKET_LABEL)])
      .map((m) => ({
        quote: short(m[0]),
        message:
          'Nhãn của phiếu giao việc lọt vào bài, bỏ phần trước dấu hai chấm',
      })),
  ),
  rule('WR-88', 'W', ({ draft, outline }) => {
    const planned = outline?.sections ?? [];
    if (planned.length !== draft.sections.length) return [];
    return planned.flatMap((p, i) => {
      const text = draft.sections[i].text;
      if (!text.trim()) return [];
      const have = new Set(tokens(`${draft.sections[i].heading} ${text}`));
      return (p.mustCover ?? []).flatMap((idea) => {
        if (WRITER_NOTE.test(nfc(idea))) return [];
        const need = contentWords(idea.split(';')[0]);
        if (need.length < MIN_IDEA_WORDS) return [];
        const share = need.filter((w) => have.has(w)).length / need.length;
        return share < IDEA_SHARE
          ? [
              {
                quote: p.heading,
                message: `Mục chưa nói ý đã giao: "${short(idea)}"`,
              },
            ]
          : [];
      });
    });
  }),
  rule('WR-89', 'W', ({ draft }) => {
    const { title, meta, slug, focusKeyword, sections } = draft;
    const out: Out[] = [];
    const add = (ok: boolean, message: string, quote?: string) => {
      if (!ok) out.push({ message, ...(quote ? { quote } : {}) });
    };
    const t = chars(title);
    const m = chars(meta);
    const at = phraseIndex(title, focusKeyword);
    add(t >= 50 && t <= 60, `Title dài ${t} ký tự, nên 50 đến 60`, title);
    add(
      at >= 0 && at <= t / 2,
      'Từ khóa chính chưa nằm ở nửa đầu title',
      title,
    );
    add(
      m >= 120 && m <= 160,
      `Meta dài ${m} ký tự, nên 120 đến 160`,
      short(meta),
    );
    add(
      phraseIndex(meta, focusKeyword) >= 0,
      'Meta chưa có từ khóa chính',
      short(meta),
    );
    add(
      slug.length <= MAX_SLUG,
      `Slug dài ${slug.length} ký tự, nên tối đa ${MAX_SLUG}`,
      slug,
    );
    add(
      phraseIndex(slug, focusKeyword) >= 0,
      'Slug chưa có từ khóa chính',
      slug,
    );
    add(
      sections.some((s) => phraseIndex(s.heading, focusKeyword) >= 0),
      'Chưa có H2 hoặc H3 nào chứa từ khóa chính',
    );
    return out;
  }),
  rule('WR-90', 'W', ({ draft }) => {
    if (BOX_TOPIC.test(nfc(`${draft.focusKeyword} ${draft.title}`))) return [];
    return paragraphs(draft)
      .flatMap((p) => p.split('\n'))
      .filter((line) => BOX_SIZE.test(line))
      .map((line) => ({
        quote: short(line),
        message: `Kích thước dài × rộng × cao không phải thông số để chọn "${draft.focusKeyword}"`,
      }));
  }),
  rule('WR-91', 'W', ({ draft }) =>
    paragraphs(draft)
      .filter((p) => !/^\s*(?:\||[-*]\s|\d+[.)]\s)/.test(p))
      .map((p) => ({ p, n: words(p).length }))
      .filter(({ n }) => n > MAX_PARAGRAPH_WORDS)
      .map(({ p, n }) => ({
        quote: short(p),
        message: `Đoạn dài ${n} từ, nên tách dưới ${MAX_PARAGRAPH_WORDS} từ`,
      })),
  ),
];

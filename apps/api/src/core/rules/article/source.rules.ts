// Rules that compare article text with its assigned sources (spec §7 and §8 bước 11).
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import {
  containsPhrase,
  nfc,
  normalizeNumbers,
  sentences,
  words,
} from '../text/normalize';
import { parts } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  level: Level,
  check: (i: ArticleCheckInput, cfg: RuleConfig) => Out[],
): Rule<ArticleCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

const short = (s: string) => s.trim().split(/\s+/).slice(0, 20).join(' ');
const norm = (s: string) =>
  words(s)
    .map((w) => w.toLowerCase())
    .join(' ');
const COPY_RUN = 8;

/** A listed phrase may appear only if the sources assigned to that part say it too. */
const needsSource = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
) =>
  rule(id, level, ({ draft, outline, sources }, cfg) =>
    parts(draft, outline).flatMap((p) => {
      const allowed = sources
        .filter((s) => p.sourceIds.includes(s.id))
        .map((s) => s.text)
        .join('\n');
      return sentences(p.text).flatMap((sentence) =>
        pick(cfg)
          .filter(
            (x) => containsPhrase(sentence, x) && !containsPhrase(allowed, x),
          )
          .map((x) => ({
            quote: short(sentence),
            message: `${message}: "${x}"`,
          })),
      );
    }),
  );

/** Sentences of each part, each marked when a valid claim backs it. */
function cited({ draft, outline, sources }: ArticleCheckInput) {
  return parts(draft, outline).map((p) => ({
    heading: p.heading,
    sentences: sentences(p.text).map((text) => ({
      text,
      backed: (draft.claims ?? []).some(
        (c) =>
          norm(c.sentence) === norm(text) &&
          p.sourceIds.includes(c.sourceId) &&
          sources.some((s) => s.id === c.sourceId),
      ),
    })),
  }));
}

export const sourceRules: Rule<ArticleCheckInput>[] = [
  needsSource(
    'G-01',
    'H',
    (c) => c.commitments,
    'Cam kết hoặc chứng nhận không có trong nguồn',
  ),
  needsSource(
    'WR-29',
    'H',
    (c) => c.safetyClaims,
    'Tuyên bố an toàn, y tế, môi trường không có trong nguồn',
  ),
  needsSource(
    'WR-21',
    'H',
    (c) => c.storyClaims,
    'Chuyện khách hàng hoặc thử nghiệm không có trong nguồn',
  ),
  needsSource('WR-26', 'B', (c) => c.estimates, 'Ước đoán thay dữ liệu'),
  rule('G-02', 'H', ({ draft, sources }) => {
    const known = new Set(sources.map((s) => s.id));
    const used = [
      ...draft.sections.flatMap((s) => s.sourceIds),
      ...(draft.claims ?? []).map((c) => c.sourceId),
    ];
    return [...new Set(used)]
      .filter((id) => !known.has(id))
      .map((id) => ({ quote: id, message: `Nguồn "${id}" không tồn tại` }));
  }),
  rule('G-10', 'H', ({ draft, outline, sources }) => {
    const open = new Set(
      sources
        .filter((s) => !s.confidential)
        .flatMap((s) => normalizeNumbers(s.text)),
    );
    const secret = sources.filter((s) => s.confidential);
    const copied = (sentence: string) => {
      const w = norm(sentence).split(' ');
      return secret.some((s) => {
        const hay = ` ${norm(s.text)} `;
        return w.some(
          (_x, i) =>
            i + COPY_RUN <= w.length &&
            hay.includes(` ${w.slice(i, i + COPY_RUN).join(' ')} `),
        );
      });
    };
    const leaked = (sentence: string) =>
      normalizeNumbers(sentence).some(
        (n) =>
          !open.has(n) &&
          secret.some((s) => normalizeNumbers(s.text).includes(n)),
      );
    return parts(draft, outline).flatMap((p) =>
      sentences(p.text)
        .filter((x) => copied(x) || leaked(x))
        .map((x) => ({
          quote: short(x),
          message: 'Lấy từ tài liệu gắn nhãn nội bộ',
        })),
    );
  }),
  rule('WR-20', 'B', ({ draft, outline, sources }) => {
    const all = new Set(sources.flatMap((s) => normalizeNumbers(s.text)));
    return parts(draft, outline).flatMap((p) =>
      sentences(p.text)
        .filter((s) => normalizeNumbers(s).some((n) => !all.has(n)))
        .map((s) => ({
          quote: short(s),
          message: 'Câu có số liệu không có nguồn, cần người duyệt',
        })),
    );
  }),
  rule('WR-22', 'B', (i) => {
    const all = cited(i).flatMap((p) => p.sentences);
    const unbacked = all
      .filter((s) => normalizeNumbers(s.text).length > 0 && !s.backed)
      .map((s) => ({
        quote: short(s.text),
        message: 'Câu có dữ kiện chưa kèm id nguồn hợp lệ',
      }));
    const stray = (i.draft.claims ?? [])
      .filter((c) => !all.some((s) => norm(s.text) === norm(c.sentence)))
      .map((c) => ({
        quote: short(c.sentence),
        message: 'Dẫn nguồn cho câu không có trong bài',
      }));
    return [...unbacked, ...stray];
  }),
  rule('WR-15', 'B', (i) =>
    cited(i)
      .filter(
        (p) => p.heading !== 'mở bài' && !p.sentences.some((s) => s.backed),
      )
      .map((p) => ({
        quote: p.heading,
        message: 'Mục không có chi tiết nào lấy từ nguồn',
      })),
  ),
  rule('WR-37', 'B', (i, cfg) =>
    cited(i).flatMap((p) =>
      p.sentences
        .filter((s) => !s.backed)
        .flatMap((s) =>
          cfg.dataOnly
            .filter((x) => containsPhrase(nfc(s.text), x))
            .slice(0, 1)
            .map((x) => ({
              quote: short(s.text),
              message: `"${x}" chỉ dùng khi cùng câu có dữ kiện từ nguồn`,
            })),
        ),
    ),
  ),
];

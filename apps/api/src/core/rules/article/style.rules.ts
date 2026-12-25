// Code part of writing rules that need only the article text.
import type { RuleConfig } from '../config/rule-config';
import type { Finding, Level, Rule } from '../engine/types';
import { containsPhrase, nfc, sentences, words } from '../text/normalize';
import { type ArticleDraft, paragraphs } from './article.type';
import type { ArticleCheckInput } from './structure.rules';

type Out = { quote?: string; message: string };
const rule = (
  id: string,
  level: Level,
  check: (a: ArticleDraft, cfg: RuleConfig) => Out[],
): Rule<ArticleCheckInput> => ({
  id,
  level,
  enforce: ['C'],
  check: (i, cfg): Finding[] =>
    check(i.draft, cfg).map((f) => ({ ruleId: id, level, ...f })),
});

const short = (s: string) => s.trim().split(/\s+/).slice(0, 20).join(' ');
const allSentences = (a: ArticleDraft) => paragraphs(a).flatMap(sentences);
const blocksOf = (a: ArticleDraft) => [
  a.intro,
  ...a.sections.map((s) => s.text),
];

const phrases = (
  id: string,
  level: Level,
  pick: (c: RuleConfig) => string[],
  message: string,
) =>
  rule(id, level, (a, cfg) =>
    allSentences(a).flatMap((s) =>
      pick(cfg)
        .filter((p) => containsPhrase(s, p))
        .map((p) => ({ quote: short(s), message: `${message}: "${p}"` })),
    ),
  );

/** What a reader pays is general knowledge; the cost of our own goods is not. */
const COST = 'giá vốn';
const OUR_COST =
  /hupuna|chúng tôi|bên mình|nhà cung cấp|giá vốn (?:của )?(?:hộp|thùng|sản phẩm|mặt hàng|loại|mẫu)(?: hàng)? (?:này|trên|của hupuna)|\d\s*(?:đ|đồng|vnđ|vnd|k|nghìn|triệu)(?!\p{L})/u;

const VIETNAMESE =
  /[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]/i;
const ITEM = /^\s*(?:[-*]|\d+\.)\s+/;
const SHORT_LIST = 'Danh sách dưới 3 ý, viết thành câu';

/** First line of every markdown or HTML list that has fewer than 3 items. */
function shortLists(text: string): string[] {
  const out: string[] = [];
  let run: string[] = [];
  for (const line of [...text.split('\n'), 'x']) {
    if (ITEM.test(line)) run.push(line);
    else if (line.trim() && run.length) {
      if (run.length < 3) out.push(run[0]);
      run = [];
    }
  }
  for (const m of text.matchAll(/<(ul|ol)[\s>][\s\S]*?<\/\1>/g))
    if ((m[0].match(/<li[\s>]/g) ?? []).length < 3) out.push(m[0]);
  return out;
}

export const styleRules: Rule<ArticleCheckInput>[] = [
  rule('WR-07', 'W', (a) =>
    blocksOf(a)
      .flatMap(shortLists)
      .map((s) => ({ quote: short(s), message: SHORT_LIST })),
  ),
  rule('WR-12', 'W', (a) =>
    blocksOf(a)
      .map((t) => sentences(t)[0] ?? '')
      .filter((s) => s.endsWith('?'))
      .map((s) => ({
        quote: short(s),
        message: 'Mở bài hoặc mở mục bằng câu hỏi',
      })),
  ),
  phrases(
    'WR-28',
    'W',
    (c) => c.competitorComparisons,
    'So sánh với hàng hoặc đơn vị khác',
  ),
  phrases('WR-44', 'W', (c) => c.closingLines, 'Dòng chốt lặp ý'),
  // Was G-10, which two different rules shared; the internal-terms one keeps the meaning at H (spec §7).
  rule('G-20', 'H', (a, cfg) =>
    allSentences(a).flatMap((s) =>
      cfg.internalTerms
        .filter(
          (p) =>
            containsPhrase(s, p) &&
            !(p === COST && !OUR_COST.test(nfc(s).toLowerCase())),
        )
        .map((p) => ({ quote: short(s), message: `Thông tin nội bộ: "${p}"` })),
    ),
  ),
  rule('G-11', 'W', (a) =>
    allSentences(a)
      .filter((s) => words(s).length >= 6 && !VIETNAMESE.test(nfc(s)))
      .map((s) => ({
        quote: short(s),
        message: 'Câu không có dấu tiếng Việt',
      })),
  ),
  rule('G-19', 'W', (a, cfg) => {
    // English in parentheses is allowed as a gloss.
    const text = paragraphs(a)
      .join('\n')
      .replace(/\([^)]*\)/g, ' ');
    return cfg.englishWords
      .filter(
        (w) => containsPhrase(text, w) && !containsPhrase(a.focusKeyword, w),
      )
      .map((w) => ({ quote: w, message: `Chêm tiếng Anh "${w}"` }));
  }),
];

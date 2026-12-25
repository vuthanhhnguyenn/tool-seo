import type { ExportPackage } from "@seo/shared";
import { occurrences, tokens } from "./seo-check";

/** Rank Math reads up to five focus keywords; the first is the main one. */
const MAX_FOCUS_KEYWORDS = 5;
/** The whole address counts, not only the slug. */
const MAX_URL = 75;
const SITE = "https://hupuna.com/";
const COMFORTABLE_DENSITY = 2;
const MAX_PARAGRAPH = 120;

/** What Rank Math will find in the copied article: links by kind, and pictures that really have a file. */
export function packContents(pack: Pick<ExportPackage, "html" | "images" | "focusKeyword" | "sourcesHtml">) {
  // The export opens outside pages in a new tab; a photo credit is nofollow and does not count.
  const links = [...`${pack.html}${pack.sourcesHtml}`.matchAll(/<a\s[^>]*>/g)].map(([tag]) => tag).filter((tag) => !tag.includes("nofollow"));
  const external = links.filter((tag) => tag.includes('target="_blank"')).length;
  const pictures = pack.images.filter((i) => i.selected !== false && !i.pending && (i.generatedImageId || i.referenceUrl || i.publishedUrl));
  const focus = tokens(pack.focusKeyword);
  return {
    internal: links.length - external,
    external,
    images: pictures.length,
    focusAlt: focus.length > 0 && pictures.some((i) => occurrences(tokens(i.alt), focus) > 0),
  };
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&nbsp;": " " };
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&(?:amp|lt|gt|quot|#39|#x27|nbsp);/g, (entity) => ENTITIES[entity]);

/** What stands under the body: FAQ, related posts, sources. */
export const closingHtml = (pack: Pick<ExportPackage, "faqHtml" | "relatedHtml" | "sourcesHtml">) =>
  [pack.faqHtml, pack.relatedHtml, pack.sourcesHtml].map((part) => part.trim()).filter(Boolean).join("\n");

/** One paste for the Văn bản tab of WordPress, FAQ schema included. */
export const fullHtml = (pack: Pick<ExportPackage, "html" | "faqHtml" | "relatedHtml" | "sourcesHtml" | "faqSchema">) =>
  [pack.html.trim(), closingHtml(pack), pack.faqSchema.trim()].filter(Boolean).join("\n");

/** Times any of the phrases appears, longest first, so "hộp gỗ thông" is not counted again as "hộp gỗ". */
function countAny(text: string[], phrases: string[][]): number {
  const longest = phrases.filter((phrase) => phrase.length > 0).sort((a, b) => b.length - a.length);
  let count = 0;
  for (let i = 0; i < text.length;) {
    const hit = longest.find((phrase) => phrase.every((word, j) => text[i + j] === word));
    if (hit) count++;
    i += hit ? hit.length : 1;
  }
  return count;
}

/** Everything a reader sees below the title, as words. */
const articleWords = (pack: Pick<ExportPackage, "html" | "faqHtml" | "relatedHtml" | "sourcesHtml">) => tokens(plain(`${pack.html}\n${closingHtml(pack)}`));

/**
 * The main keyword, then the secondary ones the article uses most: one that is not in the text only lowers the score.
 * Rank Math adds up the density of all of them, so one that would push it over the comfortable limit is left out.
 */
export function focusKeywords(pack: Pick<ExportPackage, "html" | "faqHtml" | "relatedHtml" | "sourcesHtml" | "focusKeyword" | "secondaryKeywords">): string[] {
  const text = articleWords(pack);
  const main = tokens(pack.focusKeyword);
  const seen = new Set([main.join(" ")]);
  const used = pack.secondaryKeywords
    .map((keyword) => ({ keyword: keyword.trim(), words: tokens(keyword) }))
    .filter(({ words }) => words.length > 0 && !seen.has(words.join(" ")) && seen.add(words.join(" ")))
    .map((item) => ({ ...item, count: occurrences(text, item.words) }))
    .filter(({ count }) => count > 0)
    .sort((a, b) => b.count - a.count);
  const chosen = [{ keyword: pack.focusKeyword, words: main }];
  for (const item of used) {
    if (chosen.length === MAX_FOCUS_KEYWORDS) break;
    if (countAny(text, [...chosen, item].map(({ words }) => words)) <= text.length * COMFORTABLE_DENSITY / 100) chosen.push(item);
  }
  return chosen.map(({ keyword }) => keyword);
}

/** "part" is a test that gives only some of its points. */
export type RankMathCheck = { label: string; state: "ok" | "part" | "no" };

/** Rank Math's own tests with its own limits (rankmath.com/kb/score-100-in-tests), run on exactly what will be pasted. */
export function rankMathChecks(pack: ExportPackage): RankMathCheck[] {
  const contents = packContents(pack);
  const key = tokens(pack.focusKeyword);
  const has = (text: string) => occurrences(tokens(text), key) > 0;
  const html = `${pack.html}\n${closingHtml(pack)}`;
  const words = articleWords(pack);
  const count = countAny(words, focusKeywords(pack).map(tokens));
  const density = words.length ? Math.round((count / words.length) * 1000) / 10 : 0;
  // A phrase that starts inside the first tenth may end just after it.
  const start = words.slice(0, Math.ceil(words.length / 10) + key.length - 1);
  const headings = [...html.matchAll(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/g)].map(([, text]) => plain(text));
  const long = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/g)].filter(([, text]) => tokens(plain(text)).length > MAX_PARAGRAPH).length;
  const title = tokens(pack.title);
  const address = SITE.length + pack.slug.length + 1;
  const pass = (label: string, ok: boolean): RankMathCheck => ({ label, state: ok ? "ok" : "no" });
  const grade = (label: string, value: number, full: number, some: number): RankMathCheck => ({ label, state: value >= full ? "ok" : value >= some ? "part" : "no" });
  return [
    pass("Từ khóa chính trong Title SEO", has(pack.title)),
    pass("Từ khóa chính ở nửa đầu Title SEO", occurrences(title.slice(0, Math.ceil(title.length / 2) + key.length - 1), key) > 0),
    pass("Title SEO có con số", /\d/.test(pack.title)),
    pass("Từ khóa chính trong Description", has(pack.meta)),
    pass("Từ khóa chính trong đường dẫn", has(pack.slug)),
    pass(`Địa chỉ trang dài ${address}/${MAX_URL} ký tự`, address <= MAX_URL),
    pass("Từ khóa chính ở 10% đầu bài", occurrences(start, key) > 0),
    pass("Từ khóa chính trong H2 hoặc H3", headings.some(has)),
    { label: `Mật độ các Focus Keyword ${density.toFixed(1).replace(".", ",")}% (đủ điểm từ 1% đến 2,5%)`, state: density > 2.5 || density < 0.5 ? "no" : density >= 1 ? "ok" : "part" },
    grade(`${words.length.toLocaleString("vi-VN")} từ (đủ điểm từ 2.500 từ)`, words.length, 2500, 600),
    pass(long ? `${long} đoạn dài hơn ${MAX_PARAGRAPH} từ` : `Không đoạn nào quá ${MAX_PARAGRAPH} từ`, long === 0),
    pass(`${contents.internal} link nội bộ`, contents.internal > 0),
    pass(`${contents.external} link ngoài dofollow`, contents.external > 0),
    grade(`${contents.images} ảnh (đủ điểm từ 4 ảnh)`, contents.images, 4, 1),
    pass("Alt ảnh có từ khóa chính", contents.focusAlt),
  ];
}

/** Tests that depend on WordPress itself; no text can pass them from here. */
export const RANK_MATH_OUTSIDE = [
  "Mục lục: chỉ đạt khi website dùng plugin mục lục mà Rank Math nhận ra. Mục lục có sẵn của theme có thể không được tính.",
  "Content AI: chỉ đạt khi dùng tính năng trả phí này của Rank Math.",
  "Power word và cảm xúc trong Title: Rank Math dò theo danh sách từ riêng của ngôn ngữ website, nên tool không biết trước được.",
];

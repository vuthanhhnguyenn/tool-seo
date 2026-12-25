// Onpage checks shown while typing. The rule engine in the BE stays the judge at approval.
import type { DraftDoc } from "@seo/shared";

export type SeoMissing = { label: string; items: string[] };
export type SeoItem = {
  id: string; label: string; ok: boolean; detail: string; missing?: SeoMissing[];
  /** Search engines and Rank Math weigh this most; the others only need to be reasonable. */
  key: boolean;
};

const KEY_ITEMS = new Set(["title-start", "h1-keyword", "meta-keyword", "slug-seo", "intro-keyword", "one-h1"]);

/** The article's keyword set and images used for on-page checks (spec §6.2 + Rank Math checklist). */
export type SeoExtra = {
  terms?: string[][];
  longTail?: string[];
  images?: Array<{ alt: string; selected?: boolean }>;
  /** Links under "Nguồn tham khảo" that pass value; they are added when the article is copied. */
  sourceLinks?: number;
};

/** Lower case, accents removed, split into words. */
export const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

export function occurrences(text: string[], phrase: string[]): number {
  if (phrase.length === 0) return 0;
  let found = 0;
  for (let i = 0; i + phrase.length <= text.length; i++) if (phrase.every((w, j) => text[i + j] === w)) found++;
  return found;
}

const length = (text: string) => [...text.normalize("NFC")].length;
const between = (n: number, low: number, high: number) => n >= low && n <= high;

export function seoCheck(doc: DraftDoc, focus: string, extra: SeoExtra = {}): SeoItem[] {
  const { title, h1, meta, slug, intro, sections } = doc.draft;
  const effectiveH1 = (h1 ?? "").trim() || title.trim();
  const key = tokens(focus);
  const has = (text: string) => occurrences(tokens(text), key) > 0;
  const body = [intro, ...sections.map((s) => s.text)];
  const all = body.flatMap(tokens);
  const count = body.reduce((n, text) => n + occurrences(tokens(text), key), 0);
  // Judged as it is shown: 0,46% reads as 0,5%.
  const density = all.length ? Math.round((count / all.length) * 1000) / 10 : 0;
  const extraH1 = body.some((text) => /^#\s/m.test(text));
  const slugLen = length(slug.trim());
  const subHits = sections.filter((s) => has(s.heading)).length;
  const internalCount = (doc.links ?? []).filter((l) => l.kind === "internal").length;
  const externalCount = (doc.links ?? []).filter((l) => l.kind === "external").length + (extra.sourceLinks ?? 0);
  const activeImages = (extra.images ?? []).filter((img) => img.selected !== false);
  const imageAltHits = activeImages.filter((img) => has(img.alt)).length;

  // Terms are counted per section; half of them in the whole article is enough.
  const perSection = sections.map((s, i) => {
    const own = (extra.terms?.[i] ?? []).filter((t) => t.trim());
    const missing = own.filter((t) => occurrences(tokens(s.text), tokens(t)) === 0);
    return { heading: s.heading, own, missing };
  });
  const termsTotal = perSection.reduce((n, p) => n + p.own.length, 0);
  const termsMissing = perSection.reduce((n, p) => n + p.missing.length, 0);
  // One section without its only term does not spoil an article that uses the others.
  const termsOk = termsMissing * 2 <= termsTotal;
  const termsGroups = perSection.filter((p) => p.missing.length > 0).map((p) => ({ label: p.heading, items: p.missing }));

  const longTail = (extra.longTail ?? []).filter((k) => k.trim());
  const unused = longTail.filter((k) => !body.some((text) => occurrences(tokens(text), tokens(k)) > 0));
  const longTailUsed = longTail.length - unused.length;
  const longTailOk = longTail.length === 0 || longTailUsed * 5 >= longTail.length * 3;

  const longParagraphs = body
    .flatMap((text) => text.split(/\n\s*\n/))
    .filter((p) => !/^\s*(?:\||[-*]\s|\d+[.)]\s)/.test(p) && tokens(p).length > 120).length;

  const item = (id: string, label: string, ok: boolean, detail = "", missing?: SeoMissing[]): SeoItem => ({ id, label, ok, detail, key: KEY_ITEMS.has(id), ...(missing?.length ? { missing } : {}) });
  return [
    item("title-length", "Title SEO 50–60 ký tự", between(length(title), 50, 60), `${length(title)} ký tự`),
    item("title-start", "Từ khóa chính đứng đầu Title SEO", key.length > 0 && tokens(title).slice(0, key.length).join(" ") === key.join(" ")),
    item("h1-keyword", "H1 có từ khóa chính", has(effectiveH1), `${length(effectiveH1)} ký tự`),
    item("meta-length", "Meta 120–160 ký tự", between(length(meta), 120, 160), `${length(meta)} ký tự`),
    item("meta-keyword", "Meta có từ khóa chính", has(meta)),
    item("slug-seo", "Slug ≤ 75 ký tự và có từ khóa chính", slugLen > 0 && slugLen <= 75 && has(slug), slugLen ? `${slugLen} ký tự` : "Chưa có slug"),
    item("intro-keyword", "Từ khóa chính ở đoạn mở đầu", has(intro.trim().split(/\n\s*\n/)[0] ?? "")),
    item("subheading-keyword", "Từ khóa chính trong tiêu đề phụ (H2/H3)", subHits > 0, `${subHits}/${sections.length} mục`),
    item("end-keyword", "Từ khóa chính ở mục cuối", has(sections.at(-1)?.text ?? "")),
    item("one-h1", "Chỉ có một H1", effectiveH1 !== "" && !extraH1),
    item("heading-order", "Mục đầu tiên là H2", sections[0]?.level !== 3),
    item("words", "Số từ", all.length > 0, `${all.length} từ`),
    item("density", "Mật độ từ khóa 0,5–1,5%", between(density, 0.5, 1.5), `${density.toFixed(1).replace(".", ",")}% (${count} lần)`),
    item("paragraphs", "Đoạn văn tối đa 120 từ", longParagraphs === 0, longParagraphs ? `${longParagraphs} đoạn quá dài` : ""),
    item("internal-link", "Có liên kết nội bộ", internalCount > 0, `${internalCount} link`),
    item("external-link", "Có link ra ngoài đáng tin", externalCount > 0, `${externalCount} link`),
    item("image-alt-keyword", "Từ khóa chính trong alt ảnh", activeImages.length > 0 && imageAltHits > 0, activeImages.length ? `${imageAltHits}/${activeImages.length} ảnh` : "Chưa có ảnh"),
    item("terms", "Cụm liên quan", termsOk, `${termsTotal - termsMissing}/${termsTotal}`, termsGroups),
    item("long-tail", "Từ khóa dài đã dùng (≥60%)", longTailOk, `${longTailUsed}/${longTail.length}`, unused.length ? [{ label: "Chưa dùng trong bài", items: unused }] : undefined),
  ];
}

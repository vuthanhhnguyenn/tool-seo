// Onpage checks shown while typing. The rule engine in the BE stays the judge at approval.
import type { DraftDoc } from "@seo/shared";

export type SeoItem = { id: string; label: string; ok: boolean; detail: string };

/** Lower case, accents removed, split into words. */
const tokens = (text: string): string[] =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

function occurrences(text: string[], phrase: string[]): number {
  if (phrase.length === 0) return 0;
  let found = 0;
  for (let i = 0; i + phrase.length <= text.length; i++) if (phrase.every((w, j) => text[i + j] === w)) found++;
  return found;
}

const length = (text: string) => [...text.normalize("NFC")].length;
const between = (n: number, low: number, high: number) => n >= low && n <= high;

export function seoCheck(doc: DraftDoc, focus: string): SeoItem[] {
  const { title, meta, intro, sections } = doc.draft;
  const key = tokens(focus);
  const has = (text: string) => occurrences(tokens(text), key) > 0;
  const body = [intro, ...sections.map((s) => s.text)];
  const all = body.flatMap(tokens);
  const count = body.reduce((n, text) => n + occurrences(tokens(text), key), 0);
  const density = all.length ? (count / all.length) * 100 : 0;
  const extraH1 = body.some((text) => /^#\s/m.test(text));

  const item = (id: string, label: string, ok: boolean, detail = ""): SeoItem => ({ id, label, ok, detail });
  return [
    item("title-length", "Tiêu đề 50–60 ký tự", between(length(title), 50, 60), `${length(title)} ký tự`),
    item("title-start", "Từ khóa chính đứng đầu tiêu đề", key.length > 0 && tokens(title).slice(0, key.length).join(" ") === key.join(" ")),
    item("meta-length", "Meta 120–160 ký tự", between(length(meta), 120, 160), `${length(meta)} ký tự`),
    item("meta-keyword", "Meta có từ khóa chính", has(meta)),
    item("intro-keyword", "Từ khóa chính ở đoạn mở đầu", has(intro.trim().split(/\n\s*\n/)[0] ?? "")),
    item("end-keyword", "Từ khóa chính ở mục cuối", has(sections.at(-1)?.text ?? "")),
    item("one-h1", "Chỉ có một H1 (là tiêu đề)", title.trim() !== "" && !extraH1),
    item("heading-order", "Mục đầu tiên là H2", sections[0]?.level !== 3),
    item("words", "Số từ", all.length > 0, `${all.length} từ`),
    item("density", "Mật độ từ khóa 0,5–2,5%", between(density, 0.5, 2.5), `${density.toFixed(1).replace(".", ",")}% (${count} lần)`),
  ];
}

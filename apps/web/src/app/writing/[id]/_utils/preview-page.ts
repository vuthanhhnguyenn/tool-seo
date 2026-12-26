import type { ExportPackage } from "@seo/shared";
import { insertLocalImagesIntoHtml } from "./embed-images";
import { closingHtml } from "./pack-contents";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Sizes, colours and column width measured on a post of hupuna.com, so lines and tables break as they will there. */
const STYLE = `
body { margin: 0; background: #fff; color: #333; font: 300 15px/1.7 "Poppins-SVN", Poppins, system-ui, sans-serif; overflow-wrap: break-word; }
article { max-width: 800px; margin: 0 auto; padding: 24px 12px 64px; }
h1, h2, h3 { margin: 15px 0 10px; font-weight: 600; line-height: 1.4; }
h1 { margin-top: 0; font-size: 26px; } h2 { font-size: 22px; } h3 { margin-top: 20px; font-size: 18px; }
p { margin: 0 0 10px; text-align: justify; } strong, b { font-weight: 600; } a { color: #00e; text-decoration: none; }
ul, ol { margin: 10px 0 20px; padding-left: 25px; } li { margin-bottom: 8px; line-height: 1.6; text-align: justify; }
table { width: 100%; margin: 0 0 10px; border-collapse: collapse; line-height: normal; }
th, td { border: 1px solid #dee2e6; padding: 10px; text-align: left; } th { font-weight: 700; }
@media (max-width: 767px) { h1 { font-size: 24px; } h2 { font-size: 20px; } }
`;

export const headingId = (index: number) => `heading-${index}`;

/** The same body that "Copy bài" pastes under the title, with the pictures read by address. */
export function previewBody(articleId: number, pack: ExportPackage, sections: { heading: string }[]): string {
  const addresses = Object.fromEntries(pack.images.flatMap(({ generatedImageId: id }) =>
    id ? [[id, `/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(id)}`]] : []));
  const h1 = (pack.h1 ?? "").trim() || pack.title;
  return `<h1>${escapeHtml(h1)}</h1>\n${insertLocalImagesIntoHtml(pack.html, pack.images, addresses, sections)}\n${closingHtml(pack)}`;
}

/** A page of its own; its headings carry ids so the outline beside it can jump to them. */
export function previewPage(body: string): string {
  let index = 0;
  const marked = body.replace(/<h([123])>/g, (_, level) => `<h${level} id="${headingId(index++)}">`);
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base target="_blank"><style>${STYLE}</style></head>`
    + `<body><article>${marked}</article></body></html>`;
}

const ENTITIES: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#x27;": "'", "&#39;": "'" };
const plain = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&(?:amp|lt|gt|quot|#x27|#39);/g, (entity) => ENTITIES[entity]).trim();
const count = (html: string, tag: RegExp) => html.match(tag)?.length ?? 0;

const contents = (html: string) => ({
  images: count(html, /<img\s/g),
  tables: count(html, /<table[\s>]/g),
  lists: count(html, /<[uo]l[\s>]/g),
  links: count(html, /<a\s/g),
});
export type OutlineRow = { level: 1 | 2 | 3; text: string } & ReturnType<typeof contents>;

/** Every heading in order, with what stands between it and the next one. */
export function outlineOf(body: string): OutlineRow[] {
  const headings = [...body.matchAll(/<h([123])>([\s\S]*?)<\/h\1>/g)];
  return headings.map((at, i) => ({
    level: Number(at[1]) as OutlineRow["level"],
    text: plain(at[2]),
    ...contents(body.slice(at.index + at[0].length, headings[i + 1]?.index)),
  }));
}

/** "2 ảnh, 1 bảng"; empty when there is only text. */
export const contentsLabel = (row: ReturnType<typeof contents>) =>
  ([[row.images, "ảnh"], [row.tables, "bảng"], [row.lists, "danh sách"], [row.links, "link"]] as const)
    .filter(([n]) => n > 0).map(([n, name]) => `${n} ${name}`).join(", ");

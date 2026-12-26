import type { ExportPackage } from "@seo/shared";
import { insertLocalImagesIntoHtml } from "./embed-images";
import { closingHtml } from "./pack-contents";

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Looks like a plain blog post: always on white, as readers of the website see it. */
const STYLE = `
body { margin: 0; background: #fff; color: #222; font: 17px/1.7 system-ui, sans-serif; overflow-wrap: anywhere; }
article { max-width: 780px; margin: 0 auto; padding: 24px 20px 64px; }
h1 { font-size: 1.9em; line-height: 1.25; } h2 { font-size: 1.45em; line-height: 1.3; margin-top: 1.8em; } h3 { font-size: 1.15em; margin-top: 1.4em; }
img { border-radius: 6px; } a { color: #0066cc; }
table { display: block; overflow-x: auto; border-collapse: collapse; } th, td { border: 1px solid #ddd; padding: 8px 10px; text-align: left; vertical-align: top; }
`;

/** The same body that "Copy bài có ảnh" pastes, with the pictures read by address instead of copied in. */
export function previewPage(articleId: number, pack: ExportPackage, sections: { heading: string }[]): string {
  const addresses = Object.fromEntries(pack.images.flatMap(({ generatedImageId: id }) =>
    id ? [[id, `/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(id)}`]] : []));
  const body = insertLocalImagesIntoHtml(pack.html, pack.images, addresses, sections);
  const h1 = (pack.h1 ?? "").trim() || pack.title;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base target="_blank"><style>${STYLE}</style></head>`
    + `<body><article><h1>${escapeHtml(h1)}</h1>\n${body}\n${closingHtml(pack)}</article></body></html>`;
}

import type { ExportPackage } from "@seo/shared";

type ImageItem = ExportPackage["images"][number];

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildFigure(src: string, alt: string, caption?: string): string {
  const cleanAlt = alt.trim();
  const cleanCaption = (caption ?? "").trim() || cleanAlt;
  const img = `<p align="center" style="text-align: center;"><img class="aligncenter" align="middle" src="${escapeAttr(src)}" alt="${escapeAttr(cleanAlt)}" style="display: block; margin: 0 auto; max-width: 100%; height: auto;" /></p>`;
  const captionHtml = cleanCaption
    ? `\n<p align="center" style="text-align: center;"><em>${escapeAttr(cleanCaption)}</em></p>`
    : "";
  return `${img}${captionHtml}`;
}

/**
 * Inserts local generated images (resolved as data URLs) into exported article HTML
 * at each image's `sectionIndex` and `placement` ("top" right after H2/H3, "bottom" at end of section).
 * Images that already have `publishedUrl` or `referenceUrl` are skipped because backend export already inserted them.
 */
export function insertLocalImagesIntoHtml(
  html: string,
  images: ImageItem[],
  dataUrls: Record<string, string>,
): string {
  const coverFigs: string[] = [];
  const topBySection = new Map<number, string[]>();
  const bottomBySection = new Map<number, string[]>();

  for (const img of images) {
    if (img.selected === false) continue;
    if (img.publishedUrl || img.referenceUrl) continue;
    if (typeof img.sectionIndex !== "number" || img.sectionIndex < -1) continue;
    const id = img.generatedImageId;
    if (!id || !dataUrls[id]) continue;
    const fig = buildFigure(dataUrls[id], img.alt, img.caption);
    if (img.sectionIndex === -1) {
      coverFigs.push(fig);
      continue;
    }
    const map = img.placement === "top" ? topBySection : bottomBySection;
    const list = map.get(img.sectionIndex) ?? [];
    list.push(fig);
    map.set(img.sectionIndex, list);
  }

  if (coverFigs.length === 0 && topBySection.size === 0 && bottomBySection.size === 0) return html;

  const headingRe = /<h[23]>[\s\S]*?<\/h[23]>/gi;
  const headings: { start: number; end: number }[] = [];
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(html)) !== null) {
    headings.push({ start: match.index, end: match.index + match[0].length });
  }
  if (headings.length === 0) {
    return coverFigs.length ? `${html}\n${coverFigs.join("\n")}` : html;
  }

  let out = html.slice(0, headings[0].start);
  if (coverFigs.length) {
    out = `${out.trimEnd()}\n${coverFigs.join("\n")}\n`;
  }
  for (let i = 0; i < headings.length; i++) {
    const h = headings[i];
    const nextStart = i + 1 < headings.length ? headings[i + 1].start : html.length;
    const headingTag = html.slice(h.start, h.end);
    const sectionBody = html.slice(h.end, nextStart);
    const tops = topBySection.get(i);
    const bottoms = bottomBySection.get(i);

    out += headingTag;
    if (tops?.length) out += `\n${tops.join("\n")}`;
    out += sectionBody;
    if (bottoms?.length) out += `\n${bottoms.join("\n")}\n`;
  }
  return out;
}

export async function fetchImageDataUrls(
  articleId: number,
  images: ImageItem[],
): Promise<Record<string, string>> {
  const needed = images.filter(
    (img) =>
      img.selected !== false &&
      !img.publishedUrl &&
      !img.referenceUrl &&
      typeof img.sectionIndex === "number" &&
      img.sectionIndex >= -1 &&
      Boolean(img.generatedImageId),
  );
  const entries = await Promise.all(
    needed.map(async (img) => {
      const id = img.generatedImageId!;
      const res = await fetch(`/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(id)}`);
      if (!res.ok) return null;
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(reader.error ?? new Error("Không đọc được ảnh"));
        reader.readAsDataURL(blob);
      });
      return [id, dataUrl] as const;
    }),
  );
  const result: Record<string, string> = {};
  for (const entry of entries) {
    if (entry && entry[1]) result[entry[0]] = entry[1];
  }
  return result;
}

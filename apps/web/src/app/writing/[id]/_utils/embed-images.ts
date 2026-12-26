import type { ExportPackage } from "@seo/shared";

type ImageItem = ExportPackage["images"][number];

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** " (Ảnh: author, licence)", as open licences ask for; same text as `_credit_html` in the Writer. */
function creditHtml(credit: ImageItem["credit"]): string {
  if (!credit) return "";
  const link = (url: string, label: string) =>
    /^https?:\/\//.test(url)
      ? `<a href="${escapeAttr(url)}" target="_blank" rel="nofollow noopener">${escapeAttr(label)}</a>`
      : escapeAttr(label);
  return ` (Ảnh: ${link(credit.sourceUrl, credit.creator || credit.title || "nguồn")}, ${link(credit.licenseUrl, credit.license)})`;
}

/** Pictures already on hupuna.com are shown this wide; same number as MAX_WIDTH in the Writer's export_service.py. */
const MAX_WIDTH = 800;

function buildFigure(src: string, alt: string, caption?: string, credit?: ImageItem["credit"]): string {
  const cleanAlt = alt.trim();
  const cleanCaption = (caption ?? "").trim() || cleanAlt;
  const img = `<p class="has-text-align-center text-center" align="center" style="text-align: center;"><img class="aligncenter" align="middle" src="${escapeAttr(src)}" alt="${escapeAttr(cleanAlt)}" style="display: block; margin: 0 auto; max-width: min(100%, ${MAX_WIDTH}px); height: auto;" /></p>`;
  const captionHtml = cleanCaption
    ? `\n<p class="has-text-align-center text-center" align="center" style="text-align: center;"><em>${escapeAttr(cleanCaption)}${creditHtml(credit)}</em></p>`
    : "";
  return `${img}${captionHtml}`;
}

type Section = { heading: string };

const unescapeHtml = (value: string) =>
  value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, "&");
/** The export drops invisible characters and odd spaces, so headings are compared without them. */
const plain = (value: string) => value.replace(/[\p{Cf}\s]/gu, "");

/** Where each section's own heading sits. Headings written inside a section's text are not sections. */
function sectionHeadings(html: string, sections: Section[]): ({ start: number; end: number } | null)[] {
  const all = [...html.matchAll(/<h[23]>([\s\S]*?)<\/h[23]>/gi)];
  let from = 0;
  return sections.map(({ heading }) => {
    const at = all.findIndex((m, i) => i >= from && plain(unescapeHtml(m[1])) === plain(heading));
    if (at < 0) return null;
    from = at + 1;
    return { start: all[at].index, end: all[at].index + all[at][0].length };
  });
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
  sections: Section[],
): string {
  const coverFigs: string[] = [];
  const topBySection = new Map<number, string[]>();
  const bottomBySection = new Map<number, string[]>();

  for (const img of images) {
    if (img.selected === false || img.pending) continue;
    if (img.publishedUrl || img.referenceUrl) continue;
    if (typeof img.sectionIndex !== "number" || img.sectionIndex < -1) continue;
    const id = img.generatedImageId;
    if (!id || !dataUrls[id]) continue;
    const fig = buildFigure(dataUrls[id], img.alt, img.caption, img.credit);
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

  const found = sectionHeadings(html, sections);
  const headings = found.flatMap((at, index) => (at ? [{ ...at, index }] : []));
  // A picture whose section cannot be found goes to the end of the article instead of vanishing.
  const lost = [...topBySection, ...bottomBySection].flatMap(([index, figs]) => (found[index] ? [] : figs));

  let out = headings.length ? html.slice(0, headings[0].start) : html;
  if (coverFigs.length) {
    out = `${out.trimEnd()}\n${coverFigs.join("\n")}\n`;
  }
  headings.forEach((h, i) => {
    const tops = topBySection.get(h.index);
    const bottoms = bottomBySection.get(h.index);
    out += html.slice(h.start, h.end);
    if (tops?.length) out += `\n${tops.join("\n")}`;
    out += html.slice(h.end, headings[i + 1]?.start ?? html.length);
    if (bottoms?.length) out += `\n${bottoms.join("\n")}\n`;
  });
  return lost.length ? `${out}\n${lost.join("\n")}` : out;
}

/** `missing` counts the pictures that could not be read, so the user is told the copy lacks them. */
export async function fetchImageDataUrls(
  articleId: number,
  images: ImageItem[],
): Promise<{ dataUrls: Record<string, string>; missing: number }> {
  const needed = images.filter(
    (img) =>
      img.selected !== false &&
      !img.pending &&
      !img.publishedUrl &&
      !img.referenceUrl &&
      typeof img.sectionIndex === "number" &&
      img.sectionIndex >= -1 &&
      Boolean(img.generatedImageId),
  );
  const entries = await Promise.all(
    needed.map(async (img) => {
      const id = img.generatedImageId!;
      try {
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
      } catch {
        return null;
      }
    }),
  );
  const loaded = entries.filter((entry) => entry !== null && entry[1] !== "") as (readonly [string, string])[];
  return { dataUrls: Object.fromEntries(loaded), missing: entries.length - loaded.length };
}

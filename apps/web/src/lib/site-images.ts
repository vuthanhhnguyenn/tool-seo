// Reads the company website's public picture list from this browser and keeps it in the tool.
import { SiteImageStatusSchema, type SaveSiteImages, type SiteImageStatus } from "@seo/shared";
import { z } from "zod";
import { callBe } from "./be-client";

const PER_PAGE = 100;
const AT_ONCE = 3;
/** With the pages read at once on top, still within what one save takes. */
const SAVE_AT = 600;
const MediaSchema = z.array(z.object({
  source_url: z.string(),
  alt_text: z.string().default(""),
  title: z.object({ rendered: z.string() }).default({ rendered: "" }),
}));

/** The alt says what a picture shows; the title, often the file name, is second best. */
export function toSiteImages(raw: unknown): SaveSiteImages["images"] {
  return MediaSchema.parse(raw).flatMap((media) => {
    const label = (media.alt_text.trim() || media.title.rendered).replace(/[-_\s]+/g, " ").trim().slice(0, 300);
    return label && media.source_url.length <= 500 ? [{ url: media.source_url, label }] : [];
  });
}

async function readPage(siteUrl: string, page: number) {
  const url = new URL("/wp-json/wp/v2/media", siteUrl);
  url.search = new URLSearchParams({
    per_page: String(PER_PAGE), page: String(page), media_type: "image", _fields: "source_url,alt_text,title",
  }).toString();
  for (let tried = 1; ; tried++) {
    const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(40_000) }).catch(() => null);
    if (res?.ok) return { images: toSiteImages(await res.json()), pages: Number(res.headers.get("x-wp-totalpages")) || 1 };
    if (tried === 2) throw new Error(`Trình duyệt chưa đọc được ảnh từ ${url.hostname}${res ? ` (HTTP ${res.status})` : ""}. Hãy thử lại sau ít phút.`);
  }
}

/** Pictures already kept stay until a whole reading has succeeded. */
export async function syncSiteImages(siteUrl: string, progress: (percent: number) => void): Promise<SiteImageStatus> {
  const startedAt = new Date().toISOString();
  const first = await readPage(siteUrl, 1);
  const save = (images: SaveSiteImages["images"], last: boolean) =>
    callBe(SiteImageStatusSchema, "image-sources/site/index", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ startedAt, last, images } satisfies SaveSiteImages),
    });
  let waiting = first.images;
  for (let page = 2; page <= first.pages; page += AT_ONCE) {
    const numbers = Array.from({ length: Math.min(AT_ONCE, first.pages - page + 1) }, (_, i) => page + i);
    const read = await Promise.all(numbers.map((n) => readPage(siteUrl, n)));
    waiting.push(...read.flatMap((r) => r.images));
    progress(Math.round((numbers.at(-1)! / first.pages) * 100));
    if (waiting.length >= SAVE_AT) {
      await save(waiting, false);
      waiting = [];
    }
  }
  return save(waiting, true);
}

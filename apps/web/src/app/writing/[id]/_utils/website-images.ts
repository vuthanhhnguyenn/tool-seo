// Pictures made in the tool must be on the website before WordPress can show them: it drops pasted files.
import type { ArticleDetail } from "@seo/shared";
import { z } from "zod";
import { callWebsite, type WebsiteLogin } from "./website-login";

type Picture = ArticleDetail["images"][number];

/** Pictures that go into the article but exist only in the tool. */
export const notOnWebsite = <T extends Pick<Picture, "selected" | "pending" | "generatedImageId" | "publishedUrl" | "referenceUrl" | "sectionIndex">>(images: T[]) =>
  images.filter((image) => image.selected !== false && !image.pending && image.generatedImageId
    && !image.publishedUrl && !image.referenceUrl && typeof image.sectionIndex === "number" && image.sectionIndex >= -1);

/** A clean name for search engines, such as `hop-carton-3-lop-nap-gai`. */
function seoName(alt: string, focusKeyword: string, index: number): string {
  const base = (alt.trim() || focusKeyword.trim() || `anh-${index + 1}`)
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const slug = base.length > 64 ? base.slice(0, 64).replace(/-[^-]*$/, "") : base;
  return slug || `anh-${index + 1}`;
}

/** The file name without its ending. The code at the end belongs to this one file, so an older picture is never taken for it. */
export const uploadStem = (image: Picture, focusKeyword: string, index: number) =>
  [seoName(image.alt, focusKeyword, index), image.generatedImageId?.slice(0, 6)].filter(Boolean).join("-");

/** Shown at 800 px, so 1200 stays sharp on phones and high-density screens at a tenth of the weight. */
const FILE_WIDTH = 1200;

/** The picture as a light WebP file, or as it is when the browser cannot make a lighter one. */
async function lighter(blob: Blob): Promise<Blob> {
  const source = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, FILE_WIDTH / source.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(source.width * scale);
    canvas.height = Math.round(source.height * scale);
    canvas.getContext("2d")?.drawImage(source, 0, 0, canvas.width, canvas.height);
    const made = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.8));
    return made && made.size < blob.size ? made : blob;
  } finally {
    source.close();
  }
}

/** WordPress checks that the ending fits the file. */
const ENDINGS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

/** The file for the website: light, and named for search engines. */
async function websiteFile(articleId: number, image: Picture, stem: string): Promise<File> {
  const res = await fetch(`/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(image.generatedImageId!)}`);
  if (!res.ok) throw new Error("Có ảnh chưa tải được. Hãy thử lại.");
  const file = await lighter(await res.blob());
  return new File([file], `${stem}.${ENDINGS[file.type] ?? "webp"}`, { type: file.type });
}

/** Saves one picture to the user's computer. */
export async function downloadPicture(articleId: number, image: Picture, stem: string): Promise<void> {
  const file = await websiteFile(articleId, image, stem);
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement("a"), { href: url, download: file.name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const PictureSchema = z.object({
  source_url: z.string(),
  media_details: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
}).transform((media) => ({ url: media.source_url, ...media.media_details }));
const MediaSchema = z.array(PictureSchema);
export type WebsitePicture = z.infer<typeof PictureSchema>;

/** Adds one picture to the website's media library, with its alt and title filled in. */
export async function uploadPicture(login: WebsiteLogin, articleId: number, image: Picture, stem: string): Promise<WebsitePicture> {
  const form = new FormData();
  form.set("file", await websiteFile(articleId, image, stem));
  form.set("title", image.alt);
  form.set("alt_text", image.alt);
  return PictureSchema.parse(await callWebsite(login, "/wp-json/wp/v2/media", { method: "POST", body: form }));
}

/** The newest uploads. The website answers every search with nothing, so the list itself is read. */
export async function newestOnWebsite(siteUrl: string): Promise<WebsitePicture[]> {
  const url = new URL("/wp-json/wp/v2/media", siteUrl);
  url.search = new URLSearchParams({ per_page: "100", media_type: "image", _fields: "source_url,media_details" }).toString();
  const res = await fetch(url, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(40_000) });
  if (!res.ok) throw new Error(`Chưa đọc được thư viện ảnh của ${url.hostname} (HTTP ${res.status}). Hãy thử lại sau ít phút.`);
  return MediaSchema.parse(await res.json());
}

/** Found by the code ending the name: the alt, and so the rest of the name, may have been edited since the download. */
export function uploadedAs(stem: string, pictures: WebsitePicture[]): WebsitePicture | undefined {
  const named = new RegExp(`${stem.slice(stem.lastIndexOf("-"))}(?:-\\d+|-scaled)*\\.\\w+$`, "i");
  return pictures.find((picture) => named.test(picture.url));
}

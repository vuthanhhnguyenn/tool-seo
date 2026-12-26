// Pushes a finished SEO article directly from the browser to a WordPress site as a draft,
// including uploaded WebP images, featured_media, category, and Rank Math SEO meta fields.
import type { ArticleDetail, ExportPackage } from "@seo/shared";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { insertLocalImagesIntoHtml } from "./embed-images";
import { closingHtml, focusKeywords } from "./pack-contents";
import { uploadStem } from "./website-images";
import { callWebsite, type WebsiteLogin } from "./website-login";

const LOGIN_KEY = "seo.wp-publish-login";
const DRAFT_PREFIX = "seo.wp-publish-draft.";
const CHANGED = "wp-publish-changed";
export const DEFAULT_WP_PUBLISH_URL = "https://xopnobochang.com";

const LoginSchema = z.object({ siteUrl: z.string(), user: z.string(), password: z.string() });
const PingSchema = z.object({
  ok: z.boolean(),
  enabled: z.boolean().optional(),
  version: z.string().optional(),
  rankMath: z.boolean().optional(),
  rankMathEnabled: z.boolean().optional(),
  forceDraft: z.boolean().optional(),
  defaultCategory: z.number().int().min(0).optional(),
});
const MeSchema = z.object({ name: z.string(), capabilities: z.record(z.string(), z.unknown()) });
const CategorySchema = z.object({ id: z.number().int().positive(), name: z.string(), slug: z.string() });
const MediaUploadSchema = z.object({
  id: z.number().int().positive(),
  source_url: z.string(),
  media_details: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }).optional(),
});
const PostResponseSchema = z.object({
  id: z.number().int().positive(),
  link: z.string().optional(),
  status: z.string().optional(),
});
const SavedDraftSchema = z.object({
  siteUrl: z.string(),
  postId: z.number().int().positive(),
  status: z.enum(["draft", "publish", "pending", "private", "future", "trash", "deleted"]).optional(),
  editUrl: z.string(),
  previewUrl: z.string().optional(),
  updatedAt: z.string(),
});

export type WpCategory = z.infer<typeof CategorySchema>;
export type SavedWpDraft = z.infer<typeof SavedDraftSchema>;
export type WpBridgeStatus = {
  pluginActive: boolean;
  enabled: boolean;
  version: string | null;
  rankMath: boolean;
  forceDraft: boolean;
  defaultCategory: number;
  userName: string;
};

const isApplicationPassword = (password: string) => /^[a-z0-9]{24}$/i.test(password.replace(/\s/g, ""));

/** Strips `/wp-admin`, query strings, and trailing slashes to a clean HTTPS origin. */
export function normalizeWpSiteUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Hãy nhập địa chỉ website WordPress.");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("Địa chỉ website WordPress không hợp lệ.");
  }
  if (url.protocol !== "https:") throw new Error("Website WordPress phải dùng HTTPS để dùng Mật khẩu ứng dụng.");
  return url.origin;
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}

function readStorage(key: string): string {
  try {
    return window.localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string | null) {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    throw new Error("Trình duyệt không cho lưu kết nối. Hãy thử tắt chế độ ẩn danh.");
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function useWpPublishLogin() {
  const raw = useSyncExternalStore(subscribe, () => readStorage(LOGIN_KEY), () => "");
  let login: WebsiteLogin | null = null;
  if (raw) {
    try {
      login = LoginSchema.parse(JSON.parse(raw));
    } catch {
      login = null;
    }
  }
  const save = (next: WebsiteLogin | null) => writeStorage(LOGIN_KEY, next ? JSON.stringify(next) : null);
  return { login, save };
}

export function useSavedWpDraft(articleId: number, siteUrl: string | null) {
  const key = `${DRAFT_PREFIX}${articleId}`;
  const raw = useSyncExternalStore(subscribe, () => readStorage(key), () => "");
  let draft: SavedWpDraft | null = null;
  if (raw && siteUrl) {
    try {
      const parsed = SavedDraftSchema.parse(JSON.parse(raw));
      if (new URL(parsed.siteUrl).origin === new URL(siteUrl).origin) draft = parsed;
    } catch {
      draft = null;
    }
  }
  const save = (next: SavedWpDraft | null) => writeStorage(key, next ? JSON.stringify(next) : null);
  return { draft, save };
}

/** Verifies Application Password, post/media permissions, and whether Hupuna SEO Tool Bridge plugin is active. */
export async function checkWpPublishLogin(login: WebsiteLogin): Promise<WpBridgeStatus> {
  if (!isApplicationPassword(login.password)) {
    throw new Error("Đây không phải Mật khẩu ứng dụng (24 ký tự do WordPress tạo, khác mật khẩu đăng nhập thường).");
  }
  const me = MeSchema.parse(await callWebsite(login, "/wp-json/wp/v2/users/me?context=edit&_fields=name,capabilities"));
  if (!me.capabilities.edit_posts) {
    throw new Error(`Tài khoản ${me.name} không có quyền tạo bài viết. Hãy dùng tài khoản Tác giả / Biên tập / Quản trị.`);
  }
  if (!me.capabilities.upload_files) {
    throw new Error(`Tài khoản ${me.name} không có quyền tải ảnh lên Thư viện.`);
  }
  let pluginActive = false;
  let enabled = true;
  let version: string | null = null;
  let rankMath = false;
  let forceDraft = false;
  let defaultCategory = 0;
  try {
    const ping = PingSchema.parse(await callWebsite(login, "/wp-json/hupuna-seo/v1/ping"));
    pluginActive = true;
    enabled = ping.enabled ?? ping.ok;
    version = ping.version ?? null;
    rankMath = Boolean(ping.rankMath) && ping.rankMathEnabled !== false;
    forceDraft = Boolean(ping.forceDraft);
    defaultCategory = ping.defaultCategory ?? 0;
  } catch {
    pluginActive = false;
  }
  return { pluginActive, enabled, version, rankMath, forceDraft, defaultCategory, userName: me.name };
}

export async function fetchWpCategories(login: WebsiteLogin): Promise<WpCategory[]> {
  const data = await callWebsite(login, "/wp-json/wp/v2/categories?per_page=100&_fields=id,name,slug");
  return z.array(CategorySchema).parse(data);
}

const FILE_WIDTH = 1200;
const ENDINGS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg" };

async function compressToWebp(blob: Blob): Promise<Blob> {
  if (typeof createImageBitmap === "undefined") return blob;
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

async function uploadMediaItem(
  login: WebsiteLogin,
  articleId: number,
  image: ArticleDetail["images"][number],
  stem: string,
): Promise<{ id: number; url: string }> {
  const res = await fetch(`/api/be/writing/articles/${articleId}/images/generated/${encodeURIComponent(image.generatedImageId!)}`);
  if (!res.ok) throw new Error("Có ảnh chưa tải được từ tool. Hãy thử lại.");
  const fileBlob = await compressToWebp(await res.blob());
  const file = new File([fileBlob], `${stem}.${ENDINGS[fileBlob.type] ?? "webp"}`, { type: fileBlob.type });
  const form = new FormData();
  form.set("file", file);
  form.set("title", image.alt);
  form.set("alt_text", image.alt);
  if (image.caption?.trim()) form.set("caption", image.caption.trim());
  const uploaded = MediaUploadSchema.parse(
    await callWebsite(login, "/wp-json/wp/v2/media", {
      method: "POST",
      headers: { "x-hupuna-seo-tool": "1" },
      body: form,
    }),
  );
  return { id: uploaded.id, url: uploaded.source_url };
}

/** Builds the WordPress post payload (HTML + Rank Math meta) ready for `POST /wp-json/wp/v2/posts`. */
export function buildWpPostPayload(params: {
  pack: ExportPackage;
  sections: { heading: string }[];
  uploadedUrls: Record<string, string>;
  replacedUrls: Record<string, string>;
  featuredMediaId: number | null;
  categoryId: number | null;
  status: "draft" | "publish";
}) {
  const { pack, sections, uploadedUrls, replacedUrls, featuredMediaId, categoryId, status } = params;
  const h1 = (pack.h1 ?? "").trim() || pack.title;
  let bodyHtml = insertLocalImagesIntoHtml(pack.html, pack.images, uploadedUrls, sections);
  for (const [oldUrl, nextUrl] of Object.entries(replacedUrls)) {
    if (oldUrl && nextUrl && oldUrl !== nextUrl) {
      bodyHtml = bodyHtml.split(oldUrl).join(nextUrl);
    }
  }
  const closing = closingHtml(pack);
  const content = [bodyHtml.trim(), closing, pack.faqSchema.trim()].filter(Boolean).join("\n");
  return {
    title: h1,
    slug: pack.slug,
    content,
    status,
    ...(categoryId ? { categories: [categoryId] } : {}),
    ...(featuredMediaId ? { featured_media: featuredMediaId } : {}),
    meta: {
      rank_math_title: pack.title,
      rank_math_description: pack.meta,
      rank_math_focus_keyword: focusKeywords(pack).join(", "),
    },
  };
}

/** Uploads approved images that belong to this article to the target WP site, then creates/updates the post. */
export async function publishArticleToWordPress(params: {
  login: WebsiteLogin;
  articleId: number;
  pack: ExportPackage;
  images: ArticleDetail["images"];
  sections: { heading: string }[];
  categoryId: number | null;
  existingPostId?: number | null;
  status?: "draft" | "publish";
  onProgress?: (text: string) => void;
}): Promise<SavedWpDraft> {
  const { login, articleId, pack, images, sections, categoryId, existingPostId, status = "draft", onProgress } = params;
  const targetOrigin = new URL(login.siteUrl).origin;
  const activeImages = images.filter(
    (img) => img.selected !== false && !img.pending && typeof img.sectionIndex === "number" && img.sectionIndex >= -1,
  );
  const toUpload = activeImages.filter((img) => {
    if (!img.generatedImageId) return false;
    if (!img.publishedUrl) return true;
    try {
      return new URL(img.publishedUrl).origin !== targetOrigin;
    } catch {
      return true;
    }
  });

  const uploadedUrls: Record<string, string> = {};
  const replacedUrls: Record<string, string> = {};
  let featuredMediaId: number | null = null;

  for (const [index, img] of toUpload.entries()) {
    onProgress?.(`Đang tải ảnh ${index + 1}/${toUpload.length} lên ${new URL(login.siteUrl).hostname}…`);
    const stem = uploadStem(img, pack.focusKeyword, images.indexOf(img));
    const uploaded = await uploadMediaItem(login, articleId, img, stem);
    if (img.publishedUrl) {
      replacedUrls[img.publishedUrl] = uploaded.url;
    } else {
      uploadedUrls[img.generatedImageId!] = uploaded.url;
    }
    if (img.sectionIndex === -1 || featuredMediaId === null) {
      featuredMediaId = uploaded.id;
    }
  }

  onProgress?.(existingPostId ? "Đang cập nhật bản nháp trên WordPress…" : "Đang tạo bản nháp trên WordPress…");
  const payload = buildWpPostPayload({
    pack,
    sections,
    uploadedUrls,
    replacedUrls,
    featuredMediaId,
    categoryId,
    status,
  });

  const path = existingPostId ? `/wp-json/wp/v2/posts/${existingPostId}` : "/wp-json/wp/v2/posts";
  const created = PostResponseSchema.parse(
    await callWebsite(login, path, {
      method: "POST",
      headers: { "content-type": "application/json", "x-hupuna-seo-tool": "1" },
      body: JSON.stringify(payload),
    }),
  );

  const createdStatus =
    created.status === "publish" ||
    created.status === "draft" ||
    created.status === "pending" ||
    created.status === "private" ||
    created.status === "future" ||
    created.status === "trash"
      ? created.status
      : status;

  return {
    siteUrl: targetOrigin,
    postId: created.id,
    status: createdStatus,
    editUrl: `${targetOrigin}/wp-admin/post.php?post=${created.id}&action=edit`,
    previewUrl: created.link,
    updatedAt: new Date().toISOString(),
  };
}

// Multi-site WordPress client helpers: per-site browser credentials, public bridge ping, and post status sync.
import type { WpPostStatus, WpSiteRole } from "@seo/shared";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import { callWebsite, type WebsiteLogin } from "@/app/writing/[id]/_utils/website-login";

const CREDS_KEY = "seo.wp-site-creds";
const LEGACY_LOGIN_KEY = "seo.wp-publish-login";
const CHANGED = "wp-site-creds-changed";

const LoginSchema = z.object({
  siteUrl: z.string(),
  user: z.string(),
  password: z.string(),
});

const CredsMapSchema = z.record(z.string(), LoginSchema);

const PingSchema = z.object({
  ok: z.boolean(),
  enabled: z.boolean().optional(),
  version: z.string().optional(),
  rankMath: z.boolean().optional(),
  rankMathEnabled: z.boolean().optional(),
  forceDraft: z.boolean().optional(),
  defaultCategory: z.number().int().min(0).optional(),
});

const WpPostStatusResSchema = z.object({
  id: z.number().int().positive(),
  status: z.string(),
  link: z.string().optional(),
  date_gmt: z.string().optional(),
  title: z.union([z.object({ rendered: z.string().optional(), raw: z.string().optional() }), z.string()]).optional(),
});

export type WpPingResult = {
  pluginActive: boolean;
  enabled: boolean;
  version: string | null;
  rankMath: boolean;
  forceDraft: boolean;
  defaultCategory: number;
};

export type WpLivePostCheck = {
  wpStatus: WpPostStatus;
  liveUrl: string;
  wpPublishedAt: string | null;
  articleTitle?: string;
};

export const WP_ROLE_LABEL: Record<WpSiteRole, string> = {
  main: "Web chính",
  satellite: "Vệ tinh",
};

export const WP_STATUS_META: Record<WpPostStatus, { label: string; className: string }> = {
  draft: { label: "Bản nháp", className: "bg-warn/10 text-warn" },
  publish: { label: "Đã xuất bản", className: "bg-ok/10 text-ok" },
  pending: { label: "Chờ duyệt", className: "bg-accent/10 text-accent" },
  future: { label: "Hẹn giờ đăng", className: "bg-accent/10 text-accent" },
  private: { label: "Riêng tư", className: "bg-raised text-muted" },
  trash: { label: "Trong thùng rác", className: "bg-danger/10 text-danger" },
  deleted: { label: "Đã xóa trên WP", className: "bg-danger/10 text-danger" },
};

export function normalizeWpSiteOrigin(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("Hãy nhập địa chỉ website WordPress.");
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    throw new Error("Địa chỉ website WordPress không hợp lệ.");
  }
  if (url.protocol !== "https:") {
    throw new Error("Website WordPress phải dùng HTTPS để dùng Mật khẩu ứng dụng.");
  }
  return url.origin.toLowerCase();
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}

function readCredsRaw(): string {
  try {
    const multi = window.localStorage.getItem(CREDS_KEY);
    if (multi) return multi;
    const legacy = window.localStorage.getItem(LEGACY_LOGIN_KEY);
    if (!legacy) return "{}";
    const parsed = LoginSchema.parse(JSON.parse(legacy));
    const origin = normalizeWpSiteOrigin(parsed.siteUrl);
    const migrated: Record<string, WebsiteLogin> = {
      [origin]: { ...parsed, siteUrl: origin },
    };
    const serialized = JSON.stringify(migrated);
    window.localStorage.setItem(CREDS_KEY, serialized);
    return serialized;
  } catch {
    return "{}";
  }
}

function writeCredsMap(next: Record<string, WebsiteLogin>) {
  try {
    window.localStorage.setItem(CREDS_KEY, JSON.stringify(next));
  } catch {
    throw new Error("Trình duyệt không cho lưu kết nối. Hãy thử tắt chế độ ẩn danh.");
  }
  window.dispatchEvent(new Event(CHANGED));
}

export function parseCredsMap(raw: string): Record<string, WebsiteLogin> {
  if (!raw) return {};
  try {
    return CredsMapSchema.parse(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function useWpSiteCreds() {
  const raw = useSyncExternalStore(subscribe, readCredsRaw, () => "{}");
  const creds = parseCredsMap(raw);

  const getCred = (siteUrl: string | null | undefined): WebsiteLogin | null => {
    if (!siteUrl) return null;
    try {
      const origin = normalizeWpSiteOrigin(siteUrl);
      return creds[origin] ?? null;
    } catch {
      return null;
    }
  };

  const saveCred = (login: WebsiteLogin) => {
    const origin = normalizeWpSiteOrigin(login.siteUrl);
    const next = { ...creds, [origin]: { ...login, siteUrl: origin } };
    writeCredsMap(next);
  };

  const removeCred = (siteUrl: string) => {
    const origin = normalizeWpSiteOrigin(siteUrl);
    const next = { ...creds };
    delete next[origin];
    writeCredsMap(next);
  };

  return { creds, getCred, saveCred, removeCred };
}

/** Public health check against Hupuna SEO Tool Bridge (works without Application Password). */
export async function pingWpSitePublic(siteUrl: string): Promise<WpPingResult> {
  const origin = normalizeWpSiteOrigin(siteUrl);
  const res = await fetch(`${origin}/wp-json/hupuna-seo/v1/ping`, {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  }).catch(() => {
    throw new Error(`Không kết nối được ${new URL(origin).hostname}. Kiểm tra plugin Hupuna SEO Tool Bridge đã bật và mở CORS chưa.`);
  });
  if (res.status === 404) {
    return {
      pluginActive: false,
      enabled: false,
      version: null,
      rankMath: false,
      forceDraft: false,
      defaultCategory: 0,
    };
  }
  if (!res.ok) {
    throw new Error(`${new URL(origin).hostname} báo lỗi HTTP ${res.status}.`);
  }
  const ping = PingSchema.parse(await res.json());
  return {
    pluginActive: true,
    enabled: ping.enabled ?? ping.ok,
    version: ping.version ?? null,
    rankMath: Boolean(ping.rankMath) && ping.rankMathEnabled !== false,
    forceDraft: Boolean(ping.forceDraft),
    defaultCategory: ping.defaultCategory ?? 0,
  };
}

function mapWpStatus(raw: string): WpPostStatus {
  if (raw === "draft" || raw === "publish" || raw === "pending" || raw === "private" || raw === "future" || raw === "trash") {
    return raw;
  }
  return "draft";
}

function decodeHtmlEntities(text: string): string {
  if (typeof document === "undefined") return text;
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

/** Reads current status and live URL of a pushed WP post directly from WordPress REST API. */
export async function fetchWpPostLiveStatus(login: WebsiteLogin, wpPostId: number): Promise<WpLivePostCheck> {
  const bytes = new TextEncoder().encode(`${login.user}:${login.password}`);
  const auth = `Basic ${btoa(String.fromCharCode(...bytes))}`;
  const url = new URL(`/wp-json/wp/v2/posts/${wpPostId}?context=edit&_fields=id,status,link,date_gmt,title`, login.siteUrl);

  const res = await fetch(url, {
    method: "GET",
    credentials: "omit",
    cache: "no-store",
    headers: { authorization: auth },
    signal: AbortSignal.timeout(20_000),
  }).catch(() => {
    throw new Error(`Không gọi được tới ${url.hostname}.`);
  });

  if (res.status === 404 || res.status === 410) {
    return { wpStatus: "deleted", liveUrl: "", wpPublishedAt: null };
  }
  if (!res.ok) {
    // Fallback to shared error wording via callWebsite conventions
    if (res.status === 401) throw new Error(`Tài khoản ${url.hostname} không hợp lệ hoặc mật khẩu ứng dụng đã bị thu hồi.`);
    if (res.status === 403) throw new Error(`Tài khoản ${url.hostname} không có quyền xem bài #${wpPostId}.`);
    throw new Error(`${url.hostname} báo lỗi HTTP ${res.status}.`);
  }

  const parsed = WpPostStatusResSchema.parse(await res.json());
  const wpStatus = mapWpStatus(parsed.status);
  const rawTitle = typeof parsed.title === "string"
    ? parsed.title
    : parsed.title?.raw || (parsed.title?.rendered ? decodeHtmlEntities(parsed.title.rendered) : undefined);

  return {
    wpStatus,
    liveUrl: parsed.link ?? "",
    wpPublishedAt: wpStatus === "publish" && parsed.date_gmt ? `${parsed.date_gmt}Z` : null,
    articleTitle: rawTitle?.trim() || undefined,
  };
}

/** Ensures callWebsite import stays referenced for shared helper re-export if needed. */
export { callWebsite };

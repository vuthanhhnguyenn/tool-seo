// The user's own WordPress application password. It stays in this browser and goes to the website only, never to the tool's server.
import { useSyncExternalStore } from "react";
import { z } from "zod";

const KEY = "seo.website-login";
const CHANGED = "website-login-changed";
const LoginSchema = z.object({ siteUrl: z.string(), user: z.string(), password: z.string() });
export type WebsiteLogin = z.infer<typeof LoginSchema>;

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}
/** Storage can be disabled: then the user connects again after a reload. */
function read(): string {
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

/** The login saved for exactly this website. */
export function loginFrom(saved: string, siteUrl: string | null): WebsiteLogin | null {
  if (!saved || !siteUrl) return null;
  try {
    const login = LoginSchema.parse(JSON.parse(saved));
    return new URL(login.siteUrl).origin === new URL(siteUrl).origin ? login : null;
  } catch {
    return null;
  }
}

export function useWebsiteLogin(siteUrl: string | null) {
  const saved = useSyncExternalStore(subscribe, read, () => "");
  const save = (login: WebsiteLogin | null) => {
    try {
      if (login) window.localStorage.setItem(KEY, JSON.stringify(login));
      else window.localStorage.removeItem(KEY);
    } catch {
      throw new Error("Trình duyệt không cho lưu kết nối. Hãy thử tắt chế độ ẩn danh.");
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return { login: loginFrom(saved, siteUrl), save };
}

/** A password may hold characters that btoa alone refuses. */
function authorization({ user, password }: WebsiteLogin): string {
  const bytes = new TextEncoder().encode(`${user}:${password}`);
  return `Basic ${btoa(String.fromCharCode(...bytes))}`;
}

/** One call to the website as this user. */
export async function callWebsite(
  login: WebsiteLogin,
  path: string,
  init: { method?: string; body?: FormData | string; headers?: Record<string, string> } = {},
): Promise<unknown> {
  const url = new URL(path, login.siteUrl);
  if (url.protocol !== "https:") throw new Error("Website phải dùng HTTPS.");
  const res = await fetch(url, {
    ...init,
    credentials: "omit",
    cache: "no-store",
    headers: { authorization: authorization(login), ...init.headers },
    signal: AbortSignal.timeout(60_000),
  })
    .catch(() => { throw new Error(`Chưa kết nối được với ${url.hostname}. Hãy kiểm tra plugin Hupuna SEO Tool Bridge đã bật (để mở CORS) rồi thử lại.`); });
  if (res.status === 401) throw new Error("WordPress không nhận tên đăng nhập hoặc mật khẩu ứng dụng. Hãy kiểm tra và kết nối lại.");
  if (res.status === 403) throw new Error("WordPress từ chối: tài khoản này không có quyền, hoặc website đang chặn.");
  if (res.status === 413) throw new Error("Website báo file ảnh quá lớn.");
  if (!res.ok) throw new Error(`${url.hostname} báo lỗi HTTP ${res.status}. Hãy thử lại sau ít phút.`);
  return res.json();
}

const MeSchema = z.object({ name: z.string(), capabilities: z.record(z.string(), z.unknown()) });

/** WordPress makes them of 24 letters and digits, shown in groups of four. */
const isApplicationPassword = (password: string) => /^[a-z0-9]{24}$/i.test(password.replace(/\s/g, ""));

/** Refuses a login that could not upload pictures anyway. A login password is caught here, before it is sent anywhere. */
export async function checkLogin(login: WebsiteLogin): Promise<void> {
  if (!isApplicationPassword(login.password)) throw new Error("Đây không phải mật khẩu ứng dụng. Mật khẩu ứng dụng có 24 ký tự, WordPress tạo riêng cho tool, khác mật khẩu bạn dùng để đăng nhập.");
  const me = MeSchema.parse(await callWebsite(login, "/wp-json/wp/v2/users/me?context=edit&_fields=name,capabilities"));
  if (!me.capabilities.upload_files) throw new Error(`Tài khoản ${me.name} không có quyền tải ảnh. Hãy dùng tài khoản từ vai trò Tác giả trở lên.`);
}

import { afterEach, describe, expect, it, vi } from "vitest";
import { callWebsite, checkLogin, loginFrom } from "./website-login";

const login = { siteUrl: "https://hupuna.com", user: "biên tập", password: "abcd EFGH 1234 ijkl MNOP 5678" };
const answer = (status: number, body: unknown = {}) => {
  const fetched = vi.fn(async (...sent: [URL, RequestInit]) => sent && Response.json(body, { status }));
  vi.stubGlobal("fetch", fetched);
  return fetched;
};
afterEach(() => vi.unstubAllGlobals());

describe("website login", () => {
  it("is only used for the website it was made for", () => {
    const saved = JSON.stringify(login);
    expect(loginFrom(saved, "https://hupuna.com/")).toEqual(login);
    expect(loginFrom(saved, "https://hupuna.example")).toBeNull();
    expect(loginFrom("{", "https://hupuna.com")).toBeNull();
    expect(loginFrom("", "https://hupuna.com")).toBeNull();
  });

  it("goes to the website only, in a header, also with Vietnamese letters", async () => {
    const fetched = answer(200);
    await callWebsite(login, "/wp-json/x");
    const [url, init] = fetched.mock.calls[0];
    expect(url.href).toBe("https://hupuna.com/wp-json/x");
    const encoded = (init.headers as Record<string, string>).authorization.replace("Basic ", "");
    expect(Buffer.from(encoded, "base64").toString()).toBe("biên tập:abcd EFGH 1234 ijkl MNOP 5678");
  });

  it("never sends the password without HTTPS", async () => {
    const fetched = answer(200);
    await expect(callWebsite({ ...login, siteUrl: "http://hupuna.com" }, "/x")).rejects.toThrow("HTTPS");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("catches a login password before it is sent", async () => {
    const fetched = answer(200);
    await expect(checkLogin({ ...login, password: "mat-khau-thuong-123" })).rejects.toThrow("không phải mật khẩu ứng dụng");
    expect(fetched).not.toHaveBeenCalled();
  });

  it("explains a wrong password and an account that may not upload", async () => {
    answer(401);
    await expect(checkLogin(login)).rejects.toThrow("không nhận tên đăng nhập");
    answer(200, { name: "An", capabilities: { read: true } });
    await expect(checkLogin(login)).rejects.toThrow("không có quyền tải ảnh");
    answer(200, { name: "An", capabilities: { upload_files: true } });
    await expect(checkLogin(login)).resolves.toBeUndefined();
  });
});

"use client"; // brings pictures made in the tool to the website's media library

import { SiteImageStatusSchema, type ArticleDetail } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { button, field, primary, Problem } from "../../../_components/ui";
import { ArticleDetailSchema } from "../../_utils/article-contract";
import { downloadPicture, newestOnWebsite, notOnWebsite, uploadedAs, uploadPicture, uploadStem, type WebsitePicture } from "../_utils/website-images";
import { checkLogin, useWebsiteLogin, type WebsiteLogin } from "../_utils/website-login";

type Props = {
  articleId: number;
  images: ArticleDetail["images"];
  focusKeyword: string;
  disabled: boolean;
  onImages: (images: ArticleDetail["images"]) => void;
};
type Job = "upload" | "download" | "find";

export function WebsiteImages({ articleId, images, focusKeyword, disabled, onImages }: Props) {
  const [siteUrl, setSiteUrl] = useState<string | null>(null);
  const { login, save } = useWebsiteLogin(siteUrl);
  const [busy, setBusy] = useState<Job | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const waiting = notOnWebsite(images).map((image) => ({ image, stem: uploadStem(image, focusKeyword, images.indexOf(image)) }));

  useEffect(() => {
    let left = false;
    callBe(SiteImageStatusSchema, "image-sources/site/status")
      .then((status) => { if (!left) setSiteUrl(status.siteUrl); })
      .catch((cause) => { if (!left) setError(errorMessage(cause)); });
    return () => { left = true; };
  }, []);

  async function run(kind: Job, work: () => Promise<string>) {
    setBusy(kind);
    setNote("");
    setError(null);
    try {
      setNote(await work());
    } catch (cause) {
      setNote("");
      setError(errorMessage(cause));
    } finally {
      setBusy(null);
    }
  }

  async function keep(imageId: string, picture: WebsitePicture) {
    const next = await callBe(ArticleDetailSchema, `writing/articles/${articleId}/images/published`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ imageId, ...picture }),
    });
    onImages(next.images);
  }

  const upload = (as: WebsiteLogin) => run("upload", async () => {
    // Uploaded by an earlier try that broke off before the tool heard of it: must not go up twice.
    const there = await newestOnWebsite(as.siteUrl);
    for (const [done, { image, stem }] of waiting.entries()) {
      setNote(`Đang đưa ảnh ${done + 1}/${waiting.length} lên website. Giữ trang này mở.`);
      await keep(image.generatedImageId!, uploadedAs(stem, there) ?? await uploadPicture(as, articleId, image, stem));
    }
    return "";
  });

  const download = () => run("download", async () => {
    for (const { image, stem } of waiting) {
      await downloadPicture(articleId, image, stem);
      // Browsers drop downloads that start in the same instant.
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    return `Đã tải ${waiting.length} ảnh về máy. Nếu trình duyệt hỏi, hãy cho phép tải nhiều file.`;
  });

  const find = (site: string) => run("find", async () => {
    const pictures = await newestOnWebsite(site);
    let found = 0;
    // One after the other: each answer carries the whole list.
    for (const { image, stem } of waiting) {
      const uploaded = uploadedAs(stem, pictures);
      if (!uploaded) continue;
      await keep(image.generatedImageId!, uploaded);
      found++;
    }
    const lost = waiting.length - found;
    return lost ? `Nhận được ${found} ảnh, còn ${lost} ảnh chưa thấy trên website. Tải ảnh từ trang Thư viện, giữ nguyên tên file, rồi bấm lại.` : "";
  });

  const connection = login && (
    <p className="text-sm text-muted">
      Đang kết nối {new URL(login.siteUrl).hostname} bằng tài khoản {login.user}. <button type="button" className="text-link" disabled={busy !== null} onClick={() => save(null)}>Ngắt kết nối</button>
    </p>
  );
  if (waiting.length === 0) {
    return images.some((image) => image.publishedUrl) ? (
      <div className="flex flex-col gap-1">
        <p role="status" className="text-sm text-ok">Ảnh đã có trên website. Bấm Copy bài rồi dán vào tab Mã của WordPress.</p>
        {connection}
      </div>
    ) : null;
  }
  const off = disabled || busy !== null;
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label="Đưa ảnh lên website">
      <h3 className="font-semibold">Đưa {waiting.length} ảnh lên website trước khi copy</h3>
      <p className="max-w-[70ch] text-sm text-muted">
        WordPress bỏ ảnh dán kèm trong bài, nên ảnh cần nằm trong Thư viện của website trước. Tool chỉ thêm ảnh vào Thư viện, không đụng tới bài viết.
      </p>
      {login && (
        <div>
          <button type="button" className={primary} disabled={off} onClick={() => void upload(login)}>
            {busy === "upload" ? "Đang đưa lên…" : `Đưa ${waiting.length} ảnh lên website`}
          </button>
        </div>
      )}
      {connection}
      {!login && siteUrl && <Connect siteUrl={siteUrl} save={save} />}
      <details className="review-more">
        <summary>Tự tải ảnh lên bằng tay</summary>
        <div className="flex flex-col gap-3 pt-3">
          <p className="max-w-[70ch] text-sm text-muted">Tải ảnh về máy, kéo tất cả vào trang tải ảnh của WordPress, xong thì quay lại đây bấm Nhận ảnh.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={off} onClick={() => void download()}>
              {busy === "download" ? "Đang tải…" : `Tải ${waiting.length} ảnh về máy`}
            </button>
            {siteUrl && <a className={button} href={new URL("/wp-admin/media-new.php", siteUrl).href} target="_blank" rel="noopener noreferrer">Mở trang tải ảnh</a>}
            <button type="button" className={button} disabled={off || !siteUrl} onClick={() => siteUrl && void find(siteUrl)}>
              {busy === "find" ? "Đang tìm…" : "Nhận ảnh"}
            </button>
          </div>
        </div>
      </details>
      {note && <p role="status" className="text-sm text-muted">{note}</p>}
      {error && <Problem message={error} />}
    </section>
  );
}

/** Asked once per browser. */
function Connect({ siteUrl, save }: { siteUrl: string; save: (login: WebsiteLogin) => void }) {
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const host = new URL(siteUrl).hostname;
  const createUrl = new URL("/wp-admin/authorize-application.php", siteUrl);
  createUrl.searchParams.set("app_name", "Tool SEO");

  async function connect() {
    setChecking(true);
    setError(null);
    try {
      const login = { siteUrl, user: user.trim(), password: password.trim() };
      await checkLogin(login);
      save(login);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setChecking(false);
    }
  }

  return (
    <form className="flex max-w-xl flex-col gap-3 rounded-lg border border-line p-4" onSubmit={(event) => { event.preventDefault(); void connect(); }}>
      <p className="text-sm font-medium">Kết nối {host} một lần để tool tự đưa ảnh lên</p>
      <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted">
        <li><a className="text-accent hover:underline" href={createUrl.href} target="_blank" rel="noopener noreferrer">Mở trang tạo mật khẩu ứng dụng</a>, đăng nhập. Nếu ô tên còn trống thì gõ Tool SEO, rồi bấm nút đồng ý.</li>
        <li>Copy mật khẩu WordPress hiện ra, gồm 6 nhóm 4 ký tự, và dán vào đây. Mật khẩu đăng nhập thường không dùng được.</li>
      </ol>
      <label className="flex flex-col gap-1 text-sm">
        Tên đăng nhập WordPress
        <input className={field} value={user} onChange={(event) => setUser(event.target.value)} autoComplete="off" required />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Mật khẩu ứng dụng
        <input className={field} type="password" value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="new-password" required />
      </label>
      <p className="text-sm text-muted">Mật khẩu chỉ lưu trong trình duyệt này và chỉ gửi tới {host}. Đừng kết nối trên máy dùng chung.</p>
      <div><button type="submit" className={button} disabled={checking || !user.trim() || !password.trim()}>{checking ? "Đang kiểm tra…" : "Kết nối"}</button></div>
      {error && <Problem message={error} />}
    </form>
  );
}

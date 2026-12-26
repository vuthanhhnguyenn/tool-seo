"use client"; // Direct WordPress draft push (media + HTML + Rank Math meta) via Application Password

import type { ArticleDetail, ExportPackage } from "@seo/shared";
import { useEffect, useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, field, primary, Problem } from "../../../_components/ui";
import {
  checkWpPublishLogin,
  DEFAULT_WP_PUBLISH_URL,
  fetchWpCategories,
  normalizeWpSiteUrl,
  publishArticleToWordPress,
  useSavedWpDraft,
  useWpPublishLogin,
  type WpBridgeStatus,
  type WpCategory,
} from "../_utils/wp-publish";

type Props = {
  articleId: number;
  pack: ExportPackage;
  images: ArticleDetail["images"];
  sections: { heading: string }[];
  disabled: boolean;
};

export function WpPublish({ articleId, pack, images, sections, disabled }: Props) {
  const { login, save: saveLogin } = useWpPublishLogin();
  const { draft: savedDraft, save: saveDraft } = useSavedWpDraft(articleId, login?.siteUrl ?? null);

  const [siteInput, setSiteInput] = useState(DEFAULT_WP_PUBLISH_URL);
  const [userInput, setUserInput] = useState("");
  const [passInput, setPassInput] = useState("");
  const [checking, setChecking] = useState(false);

  const [bridge, setBridge] = useState<WpBridgeStatus | null>(null);
  const [categories, setCategories] = useState<WpCategory[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [postStatus, setPostStatus] = useState<"draft" | "publish">("draft");
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!login) return;
    let cancelled = false;
    void Promise.all([
      checkWpPublishLogin(login).catch(() => null),
      fetchWpCategories(login).catch(() => [] as WpCategory[]),
    ]).then(([status, cats]) => {
      if (cancelled) return;
      if (status) {
        setBridge(status);
        if (status.forceDraft) setPostStatus("draft");
      }
      setCategories(cats);
      if (cats.length > 0) {
        const preferred = status?.defaultCategory && cats.some((c) => c.id === status.defaultCategory)
          ? status.defaultCategory
          : cats[0].id;
        setCategoryId((prev) => (prev && cats.some((c) => c.id === prev) ? prev : preferred));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [login]);

  async function handleConnect() {
    setChecking(true);
    setError(null);
    try {
      const siteUrl = normalizeWpSiteUrl(siteInput);
      const next = { siteUrl, user: userInput.trim(), password: passInput.trim() };
      const status = await checkWpPublishLogin(next);
      setBridge(status);
      saveLogin(next);
      setPassInput("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setChecking(false);
    }
  }

  async function handlePush(updateExisting: boolean) {
    if (!login) return;
    setPushing(true);
    setError(null);
    setProgress("Đang chuẩn bị dữ liệu đẩy sang WordPress…");
    try {
      const result = await publishArticleToWordPress({
        login,
        articleId,
        pack,
        images,
        sections,
        categoryId,
        existingPostId: updateExisting ? savedDraft?.postId ?? null : null,
        status: postStatus,
        onProgress: setProgress,
      });
      saveDraft(result);
      setProgress("");
    } catch (cause) {
      setProgress("");
      setError(errorMessage(cause));
    } finally {
      setPushing(false);
    }
  }

  let appPasswordUrl = `${DEFAULT_WP_PUBLISH_URL}/wp-admin/authorize-application.php?app_name=Tool+SEO`;
  try {
    const origin = normalizeWpSiteUrl(siteInput);
    appPasswordUrl = `${origin}/wp-admin/authorize-application.php?app_name=Tool+SEO`;
  } catch {
    /* keep default helper link while typing */
  }

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-raised/30 p-4" aria-label="Đẩy bài viết lên WordPress">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-semibold">Đẩy bài trực tiếp lên WordPress</h3>
          <p className="text-sm text-muted">
            Tự đẩy ảnh lên Thư viện, gắn ảnh đại diện, tạo bài viết kèm đủ 3 ô Rank Math SEO (Title, Description, Focus Keyword).
          </p>
        </div>
        {login && (
          <button
            type="button"
            className="text-link text-sm"
            disabled={pushing}
            onClick={() => {
              saveLogin(null);
              setBridge(null);
              setCategories([]);
              setCategoryId(null);
              setError(null);
              setProgress("");
            }}
          >
            Ngắt kết nối
          </button>
        )}
      </div>

      {!login ? (
        <form
          className="flex max-w-xl flex-col gap-3 rounded-lg border border-line bg-surface p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void handleConnect();
          }}
        >
          <ol className="flex list-decimal flex-col gap-1 pl-5 text-sm text-muted">
            <li>Cài và bật plugin <code className="font-mono text-xs text-text">hupuna-seo-bridge.zip</code> trên WordPress (để mở CORS &amp; ghi Rank Math SEO).</li>
            <li>
              <a className="text-accent hover:underline" href={appPasswordUrl} target="_blank" rel="noopener noreferrer">
                Mở trang tạo Mật khẩu ứng dụng ↗
              </a>{" "}
              (hoặc vào <em>Thành viên → Hồ sơ → Mật khẩu ứng dụng</em>), nhập tên <strong>Tool SEO</strong> rồi dán chuỗi 24 ký tự vào đây.
            </li>
          </ol>

          <label className="flex flex-col gap-1 text-sm">
            Địa chỉ website WordPress
            <input
              className={field}
              type="url"
              value={siteInput}
              onChange={(event) => setSiteInput(event.target.value)}
              placeholder="https://xopnobochang.com"
              required
            />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Tên đăng nhập WordPress
              <input
                className={field}
                value={userInput}
                onChange={(event) => setUserInput(event.target.value)}
                autoComplete="off"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Mật khẩu ứng dụng (24 ký tự)
              <input
                className={field}
                type="password"
                value={passInput}
                onChange={(event) => setPassInput(event.target.value)}
                autoComplete="new-password"
                placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
                required
              />
            </label>
          </div>

          <div className="flex items-center gap-2">
            <button type="submit" className={primary} disabled={checking || disabled}>
              {checking ? "Đang kiểm tra kết nối…" : "Kết nối WordPress"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="text-muted">
              Đã kết nối <strong className="font-semibold text-text">{new URL(login.siteUrl).hostname}</strong> bằng tài khoản{" "}
              <strong className="font-semibold text-text">{bridge?.userName || login.user}</strong>
            </span>
            {bridge && (
              <span className={bridge.pluginActive && bridge.enabled ? "text-xs text-ok" : "text-xs text-warn"}>
                {!bridge.pluginActive
                  ? "Chưa thấy plugin hupuna-seo-bridge — Rank Math có thể chưa tự điền"
                  : !bridge.enabled
                    ? "Plugin Bridge đang tạm tắt trong Cài đặt WordPress"
                    : bridge.rankMath
                      ? "✓ Đã bật plugin Bridge · Hỗ trợ Rank Math"
                      : "✓ Đã bật plugin Bridge"}
              </span>
            )}
          </div>

          <div className="grid max-w-xl gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Chuyên mục bài viết
              <select
                className={field}
                disabled={pushing || disabled || categories.length === 0}
                value={categoryId ?? ""}
                onChange={(event) => setCategoryId(event.target.value ? Number(event.target.value) : null)}
              >
                {categories.length === 0 && <option value="">Mặc định của WordPress</option>}
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Trạng thái khi đẩy
              <select
                className={field}
                disabled={pushing || disabled || Boolean(bridge?.forceDraft)}
                value={bridge?.forceDraft ? "draft" : postStatus}
                onChange={(event) => setPostStatus(event.target.value as "draft" | "publish")}
              >
                <option value="draft">Bản nháp (khuyên dùng — kiểm tra rồi mới đăng)</option>
                <option value="publish">Đăng công khai ngay</option>
              </select>
              {bridge?.forceDraft && (
                <span className="text-xs text-muted">Cài đặt plugin WordPress đang bật chế độ chỉ cho phép Bản nháp.</span>
              )}
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className={primary}
              disabled={pushing || disabled || (bridge !== null && !bridge.enabled)}
              onClick={() => void handlePush(Boolean(savedDraft))}
            >
              {pushing
                ? "Đang đẩy lên WordPress…"
                : savedDraft
                  ? `Cập nhật lại bài #${savedDraft.postId} trên WordPress`
                  : postStatus === "draft"
                    ? "Đẩy bản nháp lên WordPress"
                    : "Đăng bài lên WordPress"}
            </button>
            {savedDraft && (
              <>
                <a className={button} href={savedDraft.editUrl} target="_blank" rel="noopener noreferrer">
                  Mở chỉnh sửa trên WordPress ↗
                </a>
                <button
                  type="button"
                  className={button}
                  disabled={pushing || disabled}
                  onClick={() => void handlePush(false)}
                >
                  Đẩy thành bài mới
                </button>
              </>
            )}
          </div>

          {progress && <p role="status" className="text-sm text-muted">{progress}</p>}
          {savedDraft && !pushing && (
            <p role="status" className="text-sm text-ok">
              ✓ Đã đẩy bài #{savedDraft.postId} lên {new URL(savedDraft.siteUrl).hostname} lúc{" "}
              {new Date(savedDraft.updatedAt).toLocaleTimeString("vi-VN")}. Mở trang chỉnh sửa để rà lại Rank Math &amp; bấm Đăng.
            </p>
          )}
        </div>
      )}

      {error && <Problem message={error} />}
    </section>
  );
}

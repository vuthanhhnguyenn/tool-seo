"use client"; // Multi-site direct WordPress push (media + HTML + Rank Math meta) with duplicate warning & central publish tracking.

import {
  WpPublishMatchesSchema,
  WpPublishRecordSchema,
  WpSiteSchema,
  type ArticleDetail,
  type ExportPackage,
  type WpPublishMatches,
  type WpSite,
} from "@seo/shared";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import {
  normalizeWpSiteOrigin,
  useWpSiteCreds,
  WP_ROLE_LABEL,
  WP_STATUS_META,
} from "@/lib/wp-sites";
import { button, field, primary, Problem } from "../../../_components/ui";
import {
  checkWpPublishLogin,
  DEFAULT_WP_PUBLISH_URL,
  fetchWpCategories,
  publishArticleToWordPress,
  type WpBridgeStatus,
  type WpCategory,
} from "../_utils/wp-publish";

const SiteListSchema = z.array(WpSiteSchema);

type Props = {
  articleId: number;
  pack: ExportPackage;
  images: ArticleDetail["images"];
  sections: { heading: string }[];
  disabled: boolean;
};

export function WpPublish({ articleId, pack, images, sections, disabled }: Props) {
  const { getCred, saveCred, removeCred } = useWpSiteCreds();

  const [sites, setSites] = useState<WpSite[]>([]);
  const [sitesLoaded, setSitesLoaded] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState<string>("");
  const [matches, setMatches] = useState<WpPublishMatches>({ byArticle: [], byKeyword: [] });

  // Quick-add site form when no site exists yet
  const [quickName, setQuickName] = useState("");
  const [quickUrl, setQuickUrl] = useState(DEFAULT_WP_PUBLISH_URL);
  const [quickRole, setQuickRole] = useState<"main" | "satellite">("satellite");
  const [addingSite, setAddingSite] = useState(false);

  // Per-site credentials form
  const [userInput, setUserInput] = useState("");
  const [passInput, setPassInput] = useState("");
  const [checking, setChecking] = useState(false);

  const [bridgeState, setBridgeState] = useState<{ key: string; data: WpBridgeStatus | null }>({ key: "", data: null });
  const [catState, setCatState] = useState<{ key: string; items: WpCategory[] }>({ key: "", items: [] });
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [postStatus, setPostStatus] = useState<"draft" | "publish">("draft");
  const [pushing, setPushing] = useState(false);
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const reloadSitesAndMatches = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({ articleId: String(articleId) });
    if (pack.focusKeyword.trim()) qs.set("keyword", pack.focusKeyword.trim());
    Promise.all([
      callBe(SiteListSchema, "wordpress/sites"),
      callBe(WpPublishMatchesSchema, `wordpress/publishes/check?${qs.toString()}`),
    ])
      .then(([siteList, matchData]) => {
        if (cancelled) return;
        setSites(siteList);
        setMatches(matchData);
        setSelectedSiteId((prev) => {
          if (prev && siteList.some((s) => s.id === prev)) return prev;
          if (matchData.byArticle[0] && siteList.some((s) => s.id === matchData.byArticle[0].siteId)) {
            return matchData.byArticle[0].siteId;
          }
          return siteList[0]?.id ?? "";
        });
      })
      .catch((cause) => {
        if (!cancelled) setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setSitesLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [articleId, pack.focusKeyword, refreshTick]);

  const selectedSite = sites.find((s) => s.id === selectedSiteId) ?? null;
  const login = selectedSite ? getCred(selectedSite.siteUrl) : null;
  const loginKey = login ? `${login.siteUrl}|${login.user}|${login.password}` : "";
  const existingOnSelected = selectedSite
    ? matches.byArticle.find((rec) => rec.siteId === selectedSite.id) ?? null
    : null;
  const bridge = bridgeState.key === loginKey ? bridgeState.data : null;
  const categories = catState.key === loginKey ? catState.items : [];

  useEffect(() => {
    if (!login || !loginKey) return;
    let cancelled = false;
    const activeLogin = login;
    const activeKey = loginKey;
    const preferredExistingCat = existingOnSelected?.categoryId ?? null;

    Promise.all([
      checkWpPublishLogin(activeLogin).catch(() => null),
      fetchWpCategories(activeLogin).catch(() => [] as WpCategory[]),
    ]).then(([status, cats]) => {
      if (cancelled) return;
      setBridgeState({ key: activeKey, data: status });
      if (status?.forceDraft) setPostStatus("draft");
      setCatState({ key: activeKey, items: cats });
      if (cats.length > 0) {
        const preferred =
          preferredExistingCat && cats.some((c) => c.id === preferredExistingCat)
            ? preferredExistingCat
            : status?.defaultCategory && cats.some((c) => c.id === status.defaultCategory)
              ? status.defaultCategory
              : cats[0].id;
        setCategoryId(preferred);
      } else {
        setCategoryId(null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [login, loginKey, existingOnSelected?.categoryId]);

  async function handleQuickAddSite(event: React.FormEvent) {
    event.preventDefault();
    setAddingSite(true);
    setError(null);
    try {
      const cleanUrl = normalizeWpSiteOrigin(quickUrl);
      const created = await callBe(WpSiteSchema, "wordpress/sites", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: quickName.trim() || new URL(cleanUrl).hostname,
          siteUrl: cleanUrl,
          role: quickRole,
          topic: "",
          note: "",
        }),
      });
      reloadSitesAndMatches();
      setSelectedSiteId(created.id);
      setQuickName("");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setAddingSite(false);
    }
  }

  async function handleConnect(event: React.FormEvent) {
    event.preventDefault();
    if (!selectedSite) return;
    setChecking(true);
    setError(null);
    try {
      const next = {
        siteUrl: normalizeWpSiteOrigin(selectedSite.siteUrl),
        user: userInput.trim(),
        password: passInput.trim(),
      };
      const status = await checkWpPublishLogin(next);
      setBridgeState({ key: `${next.siteUrl}|${next.user}|${next.password}`, data: status });
      saveCred(next);
      setPassInput("");
      // Update cached Bridge health in DB
      await callBe(WpSiteSchema, `wordpress/sites/${selectedSite.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          pluginVersion: status.pluginActive ? status.version || "1.1.0" : null,
          rankMath: status.pluginActive ? status.rankMath : null,
          forceDraft: status.pluginActive ? status.forceDraft : null,
          defaultCategory: status.pluginActive ? status.defaultCategory : null,
          lastCheckedAt: new Date().toISOString(),
        }),
      }).catch(() => undefined);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setChecking(false);
    }
  }

  async function handlePush(updateExisting: boolean) {
    if (!login || !selectedSite) return;
    setPushing(true);
    setError(null);
    setNotice(null);
    setProgress("Đang chuẩn bị dữ liệu đẩy sang WordPress…");
    try {
      const result = await publishArticleToWordPress({
        login,
        articleId,
        pack,
        images,
        sections,
        categoryId,
        existingPostId: updateExisting ? existingOnSelected?.wpPostId ?? null : null,
        status: postStatus,
        onProgress: setProgress,
      });

      const chosenCategory = categories.find((c) => c.id === categoryId);
      const savedRecord = await callBe(WpPublishRecordSchema, "wordpress/publishes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          siteId: selectedSite.id,
          articleId,
          articleTitle: (pack.h1 ?? "").trim() || pack.title,
          focusKeyword: pack.focusKeyword,
          slug: pack.slug,
          wpPostId: result.postId,
          wpStatus: result.status ?? postStatus,
          categoryId,
          categoryName: chosenCategory?.name ?? "",
          editUrl: result.editUrl,
          liveUrl: result.previewUrl ?? "",
        }),
      });

      setProgress("");
      setNotice(
        `Đã đẩy bài #${savedRecord.wpPostId} lên ${selectedSite.name} lúc ${new Date(savedRecord.updatedAt).toLocaleTimeString("vi-VN")}. Mở trang chỉnh sửa để rà lại Rank Math rồi xuất bản.`,
      );
      reloadSitesAndMatches();
    } catch (cause) {
      setProgress("");
      setError(errorMessage(cause));
    } finally {
      setPushing(false);
    }
  }

  const appPasswordUrl = selectedSite
    ? `${selectedSite.siteUrl}/wp-admin/authorize-application.php?app_name=Tool+SEO`
    : `${DEFAULT_WP_PUBLISH_URL}/wp-admin/authorize-application.php?app_name=Tool+SEO`;

  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-line bg-raised/30 p-4" aria-label="Đẩy bài viết lên WordPress">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="font-semibold">Đẩy bài trực tiếp lên WordPress</h3>
          <p className="text-sm text-muted">
            Chọn website đích (web chính hoặc vệ tinh), tự đẩy ảnh lên Thư viện, gắn ảnh đại diện và điền sẵn Rank Math SEO.
          </p>
        </div>
        <Link href="/wordpress" className="text-link text-sm">
          Quản lý danh sách website
        </Link>
      </div>

      {matches.byArticle.length > 0 && (
        <div className="flex flex-col gap-1.5 rounded-lg border border-line bg-surface p-3 text-sm">
          <span className="text-xs font-semibold text-muted">
            Bài viết này đã được đẩy lên {matches.byArticle.length} website
          </span>
          <ul className="flex flex-col gap-1">
            {matches.byArticle.map((rec) => {
              const statusMeta = WP_STATUS_META[rec.wpStatus];
              return (
                <li key={rec.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-text">{rec.siteName}</span>
                    <span className="rounded bg-raised px-1.5 py-0.5 text-muted">{WP_ROLE_LABEL[rec.siteRole]}</span>
                    <span className={`rounded px-1.5 py-0.5 font-medium ${statusMeta.className}`}>
                      {statusMeta.label}
                    </span>
                    <span className="text-muted tabular-nums">WP #{rec.wpPostId}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <a href={rec.editUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                      Mở sửa trên WP
                    </a>
                    {rec.wpStatus === "publish" && rec.liveUrl && (
                      <a href={rec.liveUrl} target="_blank" rel="noopener noreferrer" className="text-accent hover:underline">
                        Xem bài live
                      </a>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {matches.byKeyword.length > 0 && (
        <div role="status" className="rounded-lg bg-warn/8 p-3 text-xs text-warn">
          Cảnh báo trùng từ khóa: Từ khóa &ldquo;{pack.focusKeyword}&rdquo; đã có bài khác đẩy lên{" "}
          {matches.byKeyword
            .slice(0, 3)
            .map((m) => `${m.siteName} (${WP_STATUS_META[m.wpStatus].label}, bài #${m.articleId})`)
            .join(", ")}
          . Kiểm tra kỹ website đích để tránh ăn thịt từ khóa giữa các trang.
        </div>
      )}

      {!sitesLoaded ? (
        <div className="skeleton h-16 w-full" aria-label="Đang tải danh sách website" />
      ) : sites.length === 0 ? (
        <form
          className="flex max-w-xl flex-col gap-3 rounded-lg border border-line bg-surface p-4"
          onSubmit={(e) => void handleQuickAddSite(e)}
        >
          <p className="text-sm text-muted">
            Chưa có website WordPress nào trong hệ thống. Thêm website đầu tiên để bắt đầu đẩy bài và theo dõi tập trung.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Tên website
              <input
                className={field}
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder="VD: Xốp nổ bọc hàng"
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Vai trò
              <select
                className={field}
                value={quickRole}
                onChange={(e) => setQuickRole(e.target.value as "main" | "satellite")}
              >
                <option value="main">Web chính</option>
                <option value="satellite">Vệ tinh</option>
              </select>
            </label>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            Địa chỉ website (HTTPS)
            <input
              className={field}
              type="url"
              value={quickUrl}
              onChange={(e) => setQuickUrl(e.target.value)}
              placeholder="https://xopnobochang.com"
              required
            />
          </label>
          <div>
            <button type="submit" className={primary} disabled={addingSite || disabled}>
              {addingSite ? "Đang thêm…" : "Thêm website WordPress"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              Website WordPress đích
              <select
                className={field}
                disabled={pushing || disabled}
                value={selectedSiteId}
                onChange={(e) => {
                  setSelectedSiteId(e.target.value);
                  setNotice(null);
                  setError(null);
                }}
              >
                {sites.map((site) => {
                  const hasCred = Boolean(getCred(site.siteUrl));
                  return (
                    <option key={site.id} value={site.id}>
                      {site.name} ({WP_ROLE_LABEL[site.role]}){hasCred ? " — Đã kết nối" : " — Chưa kết nối"}
                    </option>
                  );
                })}
              </select>
            </label>

            {selectedSite && login && (
              <div className="flex flex-col justify-end gap-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2">
                  <span className="truncate text-muted">
                    Tài khoản: <strong className="font-semibold text-text">{bridge?.userName || login.user}</strong>
                  </span>
                  <button
                    type="button"
                    className="text-link text-xs"
                    disabled={pushing}
                    onClick={() => removeCred(selectedSite.siteUrl)}
                  >
                    Ngắt kết nối
                  </button>
                </div>
              </div>
            )}
          </div>

          {selectedSite && !login ? (
            <form
              className="flex max-w-xl flex-col gap-3 rounded-lg border border-line bg-surface p-4"
              onSubmit={(e) => void handleConnect(e)}
            >
              <p className="text-sm font-medium text-text">
                Kết nối tài khoản WordPress cho {selectedSite.name} ({new URL(selectedSite.siteUrl).hostname})
              </p>
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-xs text-muted">
                <li>
                  Cài và bật plugin{" "}
                  <a href="/downloads/hupuna-seo-bridge.zip" download className="text-accent hover:underline">
                    hupuna-seo-bridge.zip
                  </a>{" "}
                  trên WordPress.
                </li>
                <li>
                  <a className="text-accent hover:underline" href={appPasswordUrl} target="_blank" rel="noopener noreferrer">
                    Mở trang tạo Mật khẩu ứng dụng
                  </a>{" "}
                  và dán chuỗi 24 ký tự vào đây (lưu riêng trên trình duyệt máy này).
                </li>
              </ol>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  Tên đăng nhập WordPress
                  <input
                    className={field}
                    value={userInput}
                    onChange={(e) => setUserInput(e.target.value)}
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
                    onChange={(e) => setPassInput(e.target.value)}
                    autoComplete="new-password"
                    placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
                    required
                  />
                </label>
              </div>

              <div>
                <button type="submit" className={primary} disabled={checking || disabled}>
                  {checking ? "Đang kiểm tra kết nối…" : "Kết nối website này"}
                </button>
              </div>
            </form>
          ) : selectedSite && login ? (
            <div className="flex flex-col gap-3">
              {bridge && (
                <p className={bridge.pluginActive && bridge.enabled ? "text-xs text-ok" : "text-xs text-warn"}>
                  {!bridge.pluginActive
                    ? "Chưa thấy plugin Hupuna SEO Tool Bridge — Rank Math có thể chưa tự điền"
                    : !bridge.enabled
                      ? "Plugin Bridge đang tạm tắt trong Cài đặt WordPress"
                      : bridge.rankMath
                        ? `Đã bật plugin Bridge${bridge.version ? ` v${bridge.version}` : ""} · Hỗ trợ Rank Math`
                        : `Đã bật plugin Bridge${bridge.version ? ` v${bridge.version}` : ""}`}
                </p>
              )}

              <div className="grid max-w-2xl gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-sm">
                  Chuyên mục bài viết
                  <select
                    className={field}
                    disabled={pushing || disabled || categories.length === 0}
                    value={categoryId ?? ""}
                    onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : null)}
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
                    onChange={(e) => setPostStatus(e.target.value as "draft" | "publish")}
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
                  onClick={() => void handlePush(Boolean(existingOnSelected))}
                >
                  {pushing
                    ? "Đang đẩy lên WordPress…"
                    : existingOnSelected
                      ? `Cập nhật bài #${existingOnSelected.wpPostId} trên ${selectedSite.name}`
                      : postStatus === "draft"
                        ? `Đẩy bản nháp lên ${selectedSite.name}`
                        : `Đăng bài lên ${selectedSite.name}`}
                </button>

                {existingOnSelected && (
                  <>
                    <a className={button} href={existingOnSelected.editUrl} target="_blank" rel="noopener noreferrer">
                      Mở chỉnh sửa trên WordPress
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

              {progress && (
                <p role="status" className="text-sm text-muted">
                  {progress}
                </p>
              )}
              {notice && !pushing && (
                <p role="status" className="text-sm text-ok">
                  {notice}
                </p>
              )}
            </div>
          ) : null}
        </div>
      )}

      {error && <Problem message={error} />}
    </section>
  );
}

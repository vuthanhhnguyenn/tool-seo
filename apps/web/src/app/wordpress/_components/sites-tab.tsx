"use client"; // Tab 1: Manage company WordPress sites (main & satellite), bridge health, and browser credentials.

import {
  WpSiteSchema,
  type WpSite,
  type WpSiteRole,
} from "@seo/shared";
import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import {
  normalizeWpSiteOrigin,
  pingWpSitePublic,
  WP_ROLE_LABEL,
} from "@/lib/wp-sites";
import type { WebsiteLogin } from "@/app/writing/[id]/_utils/website-login";
import { checkWpPublishLogin } from "@/app/writing/[id]/_utils/wp-publish";
import { Modal } from "../../_components/modal";
import { button, EmptyState, field, primary, Problem, Spinner } from "../../_components/ui";

const AnySchema = z.unknown();

type Props = {
  sites: WpSite[];
  loading: boolean;
  creds: Record<string, WebsiteLogin>;
  createOpen: boolean;
  onCloseCreate: () => void;
  onSaveCred: (login: WebsiteLogin) => void;
  onRemoveCred: (siteUrl: string) => void;
  onChanged: () => void;
  onViewSitePublishes: (siteId: string) => void;
};

type SiteFormState = {
  id: string | null;
  name: string;
  siteUrl: string;
  role: WpSiteRole;
  topic: string;
  note: string;
};

const EMPTY_FORM: SiteFormState = {
  id: null,
  name: "",
  siteUrl: "",
  role: "satellite",
  topic: "",
  note: "",
};

function formatTime(iso: string | null): string {
  if (!iso) return "Chưa kiểm tra";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function SitesTab({
  sites,
  loading,
  creds,
  createOpen,
  onCloseCreate,
  onSaveCred,
  onRemoveCred,
  onChanged,
  onViewSitePublishes,
}: Props) {
  const [roleFilter, setRoleFilter] = useState<"all" | WpSiteRole>("all");
  const [query, setQuery] = useState("");
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [checkingAll, setCheckingAll] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [editingModal, setEditingModal] = useState<SiteFormState | null>(null);
  const [createDraft, setCreateDraft] = useState<SiteFormState>(EMPTY_FORM);
  const siteModal = editingModal ?? (createOpen ? createDraft : null);
  const setSiteModal = (next: SiteFormState | null) => {
    if (next === null) {
      setEditingModal(null);
      setCreateDraft(EMPTY_FORM);
      onCloseCreate();
    } else if (editingModal) {
      setEditingModal(next);
    } else {
      setCreateDraft(next);
    }
  };
  const [savingSite, setSavingSite] = useState(false);
  const [siteModalError, setSiteModalError] = useState<string | null>(null);

  const [connectSite, setConnectSite] = useState<WpSite | null>(null);
  const [credUser, setCredUser] = useState("");
  const [credPass, setCredPass] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  const [deletingSite, setDeletingSite] = useState<WpSite | null>(null);
  const [deleting, setDeleting] = useState(false);

  const filtered = sites.filter((site) => {
    if (roleFilter !== "all" && site.role !== roleFilter) return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      site.name.toLowerCase().includes(q) ||
      site.siteUrl.toLowerCase().includes(q) ||
      site.topic.toLowerCase().includes(q) ||
      site.note.toLowerCase().includes(q)
    );
  });

  async function persistSiteCheck(site: WpSite) {
    const ping = await pingWpSitePublic(site.siteUrl);
    await callBe(WpSiteSchema, `wordpress/sites/${site.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        pluginVersion: ping.pluginActive ? ping.version || "1.0.0" : null,
        rankMath: ping.pluginActive ? ping.rankMath : null,
        forceDraft: ping.pluginActive ? ping.forceDraft : null,
        defaultCategory: ping.pluginActive ? ping.defaultCategory : null,
        lastCheckedAt: new Date().toISOString(),
      }),
    });
    return ping;
  }

  async function handleCheckOne(site: WpSite) {
    setCheckingId(site.id);
    setActionError(null);
    setStatusMessage(null);
    try {
      const ping = await persistSiteCheck(site);
      setStatusMessage(
        ping.pluginActive
          ? `${site.name}: Bridge ${ping.version || "đang bật"}${ping.rankMath ? ", hỗ trợ Rank Math" : ""}.`
          : `${site.name}: Chưa phát hiện plugin Hupuna SEO Tool Bridge.`,
      );
      onChanged();
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      setCheckingId(null);
    }
  }

  async function handleCheckAll() {
    if (sites.length === 0) return;
    setCheckingAll(true);
    setActionError(null);
    setStatusMessage(null);
    let okCount = 0;
    let failCount = 0;
    for (const site of sites) {
      try {
        await persistSiteCheck(site);
        okCount += 1;
      } catch {
        failCount += 1;
      }
    }
    onChanged();
    setStatusMessage(
      failCount === 0
        ? `Đã kiểm tra xong ${okCount} website.`
        : `Đã kiểm tra ${okCount}/${sites.length} website (${failCount} website không phản hồi CORS hoặc đang tắt Bridge).`,
    );
    setCheckingAll(false);
  }

  async function handleSaveSite(event: React.FormEvent) {
    event.preventDefault();
    if (!siteModal) return;
    setSavingSite(true);
    setSiteModalError(null);
    try {
      const cleanUrl = normalizeWpSiteOrigin(siteModal.siteUrl);
      const payload = {
        name: siteModal.name.trim(),
        siteUrl: cleanUrl,
        role: siteModal.role,
        topic: siteModal.topic.trim(),
        note: siteModal.note.trim(),
      };
      const saved = siteModal.id
        ? await callBe(WpSiteSchema, `wordpress/sites/${siteModal.id}`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await callBe(WpSiteSchema, "wordpress/sites", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
          });
      setSiteModal(null);
      onChanged();
      // Silently ping newly added site to populate Bridge & Rank Math status
      void persistSiteCheck(saved)
        .then(() => onChanged())
        .catch(() => undefined);
    } catch (cause) {
      setSiteModalError(errorMessage(cause));
    } finally {
      setSavingSite(false);
    }
  }

  async function handleConnectSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!connectSite) return;
    setConnecting(true);
    setConnectError(null);
    try {
      const login: WebsiteLogin = {
        siteUrl: normalizeWpSiteOrigin(connectSite.siteUrl),
        user: credUser.trim(),
        password: credPass.trim(),
      };
      const status = await checkWpPublishLogin(login);
      onSaveCred(login);
      // Save latest Bridge status to DB as well
      await callBe(WpSiteSchema, `wordpress/sites/${connectSite.id}`, {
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
      setStatusMessage(`Đã kết nối ${connectSite.name} bằng tài khoản ${status.userName}.`);
      setConnectSite(null);
      setCredPass("");
      onChanged();
    } catch (cause) {
      setConnectError(errorMessage(cause));
    } finally {
      setConnecting(false);
    }
  }

  async function handleDeleteSite() {
    if (!deletingSite) return;
    setDeleting(true);
    setActionError(null);
    try {
      await callBe(AnySchema, `wordpress/sites/${deletingSite.id}`, { method: "DELETE" });
      setDeletingSite(null);
      onChanged();
    } catch (cause) {
      setActionError(errorMessage(cause));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="card flex flex-col gap-4" aria-label="Danh sách website WordPress">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            className={`${field} max-w-xs`}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tên site, tên miền, chủ đề…"
            aria-label="Tìm kiếm website"
          />
          <div className="segmented" role="group" aria-label="Lọc loại website">
            {(
              [
                ["all", "Tất cả"],
                ["main", "Web chính"],
                ["satellite", "Vệ tinh"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={roleFilter === value}
                onClick={() => setRoleFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className={button}
            disabled={checkingAll || sites.length === 0}
            onClick={() => void handleCheckAll()}
          >
            {checkingAll ? "Đang kiểm tra…" : "Kiểm tra tất cả site"}
          </button>
        </div>
      </div>

      {statusMessage && (
        <p role="status" className="rounded-lg bg-ok/8 px-3 py-2 text-sm text-ok">
          {statusMessage}
        </p>
      )}
      {actionError && <Problem message={actionError} />}

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted">
          <Spinner label="Đang tải danh sách website" />
          <span>Đang tải danh sách website…</span>
        </div>
      ) : sites.length === 0 ? (
        <EmptyState
          title="Chưa có website WordPress nào"
          description="Bấm Thêm website ở góc trên để thêm web chính (hupuna.com) và các trang vệ tinh (xopnobochang.com…)."
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không có website phù hợp bộ lọc"
          description="Thử đổi từ khóa tìm kiếm hoặc chọn lại Tất cả."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="table w-full">
            <thead>
              <tr>
                <th>Website</th>
                <th>Chủ đề phụ trách</th>
                <th>Trạng thái kỹ thuật</th>
                <th>Tài khoản máy này</th>
                <th className="text-right">Bài đã đẩy</th>
                <th className="text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((site) => {
                const origin = site.siteUrl.toLowerCase();
                const cred = creds[origin] ?? null;
                const host = (() => {
                  try {
                    return new URL(site.siteUrl).hostname;
                  } catch {
                    return site.siteUrl;
                  }
                })();
                const isBusy = checkingId === site.id || checkingAll;

                return (
                  <tr key={site.id}>
                    <td className="min-w-[200px]">
                      <div className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-text">{site.name}</span>
                          <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-muted">
                            {WP_ROLE_LABEL[site.role]}
                          </span>
                        </div>
                        <a
                          href={site.siteUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-accent hover:underline"
                        >
                          {host}
                        </a>
                        {site.note && <p className="text-xs text-muted">{site.note}</p>}
                      </div>
                    </td>

                    <td className="min-w-[140px] text-sm text-text">
                      {site.topic || <span className="text-muted">Chưa ghi</span>}
                    </td>

                    <td className="min-w-[190px]">
                      <div className="flex flex-col gap-1 text-xs">
                        {site.pluginVersion ? (
                          <span className="text-ok">
                            Bridge v{site.pluginVersion}
                            {site.rankMath ? " · Rank Math bật" : " · Chưa có Rank Math"}
                          </span>
                        ) : site.lastCheckedAt ? (
                          <span className="text-warn">Chưa thấy plugin Bridge</span>
                        ) : (
                          <span className="text-muted">Chưa kiểm tra plugin</span>
                        )}
                        <span className="text-muted">
                          {site.forceDraft ? "Ép bản nháp · " : ""}
                          Kiểm tra: {formatTime(site.lastCheckedAt)}
                        </span>
                      </div>
                    </td>

                    <td className="min-w-[165px]">
                      <div className="flex flex-col items-start gap-1 text-xs">
                        {cred ? (
                          <>
                            <span className="text-ok">Đã kết nối ({cred.user})</span>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                className="text-link text-xs"
                                onClick={() => {
                                  setConnectError(null);
                                  setCredUser(cred.user);
                                  setCredPass("");
                                  setConnectSite(site);
                                }}
                              >
                                Đổi tài khoản
                              </button>
                              <button
                                type="button"
                                className="text-xs text-muted hover:text-danger"
                                onClick={() => onRemoveCred(site.siteUrl)}
                              >
                                Ngắt kết nối
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <span className="text-muted">Chưa kết nối</span>
                            <button
                              type="button"
                              className={`${button} btn-sm`}
                              onClick={() => {
                                setConnectError(null);
                                setCredUser("");
                                setCredPass("");
                                setConnectSite(site);
                              }}
                            >
                              Kết nối tài khoản
                            </button>
                          </>
                        )}
                      </div>
                    </td>

                    <td className="text-right tabular-nums">
                      <button
                        type="button"
                        className="text-link font-semibold tabular-nums"
                        onClick={() => onViewSitePublishes(site.id)}
                        title="Xem danh sách bài đã đẩy lên website này"
                      >
                        {site.publishedCount}
                      </button>
                    </td>

                    <td className="min-w-[260px] text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          className={`${button} btn-sm`}
                          disabled={isBusy}
                          onClick={() => void handleCheckOne(site)}
                        >
                          {checkingId === site.id ? "Đang kiểm tra…" : "Kiểm tra"}
                        </button>
                        <a
                          href={`${site.siteUrl}/wp-admin/`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${button} btn-sm`}
                        >
                          WP Admin
                        </a>
                        <a
                          href={`${site.siteUrl}/wp-admin/options-general.php?page=hupuna-seo-bridge`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className={`${button} btn-sm`}
                        >
                          Cài đặt Bridge
                        </a>
                        <button
                          type="button"
                          className={`${button} btn-sm`}
                          onClick={() => {
                            setSiteModalError(null);
                            setEditingModal({
                              id: site.id,
                              name: site.name,
                              siteUrl: site.siteUrl,
                              role: site.role,
                              topic: site.topic,
                              note: site.note,
                            });
                          }}
                        >
                          Sửa
                        </button>
                        <button
                          type="button"
                          className={`${button} btn-sm text-danger`}
                          onClick={() => setDeletingSite(site)}
                        >
                          Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {siteModal && (
        <Modal
          title={siteModal.id ? "Sửa thông tin website" : "Thêm website WordPress"}
          description="Danh sách website lưu chung cho cả đội ngũ. Mật khẩu ứng dụng sẽ kết nối riêng ở từng máy."
          onClose={() => !savingSite && setSiteModal(null)}
        >
          <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => void handleSaveSite(e)}>
            <label className="flex flex-col gap-1 text-sm">
              Tên website
              <input
                className={field}
                value={siteModal.name}
                onChange={(e) => setSiteModal({ ...siteModal, name: e.target.value })}
                placeholder="VD: Xốp nổ bọc hàng"
                required
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              Địa chỉ website (HTTPS)
              <input
                className={field}
                type="url"
                value={siteModal.siteUrl}
                onChange={(e) => setSiteModal({ ...siteModal, siteUrl: e.target.value })}
                placeholder="https://xopnobochang.com"
                required
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-sm">
                Vai trò website
                <select
                  className={field}
                  value={siteModal.role}
                  onChange={(e) => setSiteModal({ ...siteModal, role: e.target.value as WpSiteRole })}
                >
                  <option value="main">Web chính</option>
                  <option value="satellite">Vệ tinh</option>
                </select>
              </label>

              <label className="flex flex-col gap-1 text-sm">
                Chủ đề / nhóm hàng phụ trách
                <input
                  className={field}
                  value={siteModal.topic}
                  onChange={(e) => setSiteModal({ ...siteModal, topic: e.target.value })}
                  placeholder="VD: Xốp nổ, màng PE"
                />
              </label>
            </div>

            <label className="flex flex-col gap-1 text-sm">
              Ghi chú cho đội ngũ
              <textarea
                className={field}
                rows={2}
                value={siteModal.note}
                onChange={(e) => setSiteModal({ ...siteModal, note: e.target.value })}
                placeholder="VD: Chỉ đẩy bài blog kiến thức, không đẩy bài giá sỉ"
              />
            </label>

            {siteModalError && <Problem message={siteModalError} />}

            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className={button} disabled={savingSite} onClick={() => setSiteModal(null)}>
                Hủy
              </button>
              <button type="submit" className={primary} disabled={savingSite}>
                {savingSite ? "Đang lưu…" : siteModal.id ? "Lưu thay đổi" : "Thêm website"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {connectSite && (
        <Modal
          title={`Kết nối ${connectSite.name}`}
          description="Mật khẩu ứng dụng chỉ lưu trên trình duyệt máy này, không gửi về máy chủ của tool."
          onClose={() => !connecting && setConnectSite(null)}
        >
          <form className="mt-4 flex flex-col gap-3" onSubmit={(e) => void handleConnectSubmit(e)}>
            <ol className="flex list-decimal flex-col gap-1 rounded-lg bg-raised p-3 pl-7 text-xs text-muted">
              <li>
                Đảm bảo đã cài và bật plugin <code className="font-mono text-text">hupuna-seo-bridge.zip</code> trên{" "}
                <strong className="font-semibold text-text">{new URL(connectSite.siteUrl).hostname}</strong>.
              </li>
              <li>
                <a
                  href={`${connectSite.siteUrl}/wp-admin/authorize-application.php?app_name=Tool+SEO`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-accent hover:underline"
                >
                  Mở trang tạo Mật khẩu ứng dụng trên WordPress
                </a>{" "}
                (hoặc vào <em>Tài khoản / Hồ sơ / Mật khẩu ứng dụng</em>) rồi dán chuỗi 24 ký tự vào ô dưới.
              </li>
            </ol>

            <label className="flex flex-col gap-1 text-sm">
              Tên đăng nhập WordPress
              <input
                className={field}
                value={credUser}
                onChange={(e) => setCredUser(e.target.value)}
                autoComplete="off"
                required
              />
            </label>

            <label className="flex flex-col gap-1 text-sm">
              Mật khẩu ứng dụng (24 ký tự)
              <input
                className={field}
                type="password"
                value={credPass}
                onChange={(e) => setCredPass(e.target.value)}
                autoComplete="new-password"
                placeholder="xxxx xxxx xxxx xxxx xxxx xxxx"
                required
              />
            </label>

            {connectError && <Problem message={connectError} />}

            <div className="mt-2 flex justify-end gap-2">
              <button type="button" className={button} disabled={connecting} onClick={() => setConnectSite(null)}>
                Hủy
              </button>
              <button type="submit" className={primary} disabled={connecting}>
                {connecting ? "Đang kiểm tra…" : "Lưu kết nối"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {deletingSite && (
        <Modal
          title={`Xóa ${deletingSite.name}?`}
          description="Website sẽ bị gỡ khỏi danh sách quản lý. Các bản ghi lịch sử bài đã đẩy trước đây vẫn được giữ lại để tra cứu."
          onClose={() => !deleting && setDeletingSite(null)}
        >
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={button} disabled={deleting} onClick={() => setDeletingSite(null)}>
              Hủy
            </button>
            <button
              type="button"
              className={`${button} text-danger`}
              disabled={deleting}
              onClick={() => void handleDeleteSite()}
            >
              {deleting ? "Đang xóa…" : "Xác nhận xóa"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

"use client"; // Tab 2: Post-publish tracker across all company WordPress sites with live WP status sync.

import type { WpPostStatus, WpPublishPage, WpPublishRecord, WpSite } from "@seo/shared";
import Link from "next/link";
import { useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import {
  fetchWpPostLiveStatus,
  WP_ROLE_LABEL,
  WP_STATUS_META,
} from "@/lib/wp-sites";
import type { WebsiteLogin } from "@/app/writing/[id]/_utils/website-login";
import { Modal } from "../../_components/modal";
import { button, EmptyState, field, Pagination, primary, Problem, Spinner } from "../../_components/ui";

const AnySchema = z.unknown();

type Props = {
  sites: WpSite[];
  data: WpPublishPage | null;
  loading: boolean;
  error: string | null;
  filterSiteId: string;
  filterStatus: "" | WpPostStatus;
  searchInput: string;
  page: number;
  pageSize: number;
  getCred: (siteUrl: string | null | undefined) => WebsiteLogin | null;
  onFilterSiteId: (siteId: string) => void;
  onFilterStatus: (status: "" | WpPostStatus) => void;
  onSearchInput: (value: string) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
  onRefresh: () => void;
};

function formatDateTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

export function PublishesTab({
  sites,
  data,
  loading,
  error,
  filterSiteId,
  filterStatus,
  searchInput,
  page,
  pageSize,
  getCred,
  onFilterSiteId,
  onFilterStatus,
  onSearchInput,
  onPageChange,
  onPageSizeChange,
  onRefresh,
}: Props) {
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncingRowId, setSyncingRowId] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingRecord, setDeletingRecord] = useState<WpPublishRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const items = data?.items ?? [];

  async function syncRecords(records: WpPublishRecord[], singleId?: string) {
    if (records.length === 0) return;
    if (singleId) setSyncingRowId(singleId);
    else setSyncingAll(true);
    setSyncNotice(null);
    setSyncError(null);

    const updates: {
      id: string;
      wpStatus: WpPostStatus;
      liveUrl?: string;
      wpPublishedAt?: string | null;
      articleTitle?: string;
    }[] = [];
    let skippedNoCred = 0;
    let failedCount = 0;
    let firstError = "";

    for (const rec of records) {
      const cred = getCred(rec.siteUrl);
      if (!cred) {
        skippedNoCred += 1;
        continue;
      }
      try {
        const fresh = await fetchWpPostLiveStatus(cred, rec.wpPostId);
        updates.push({
          id: rec.id,
          wpStatus: fresh.wpStatus,
          liveUrl: fresh.liveUrl,
          wpPublishedAt: fresh.wpPublishedAt,
          articleTitle: fresh.articleTitle,
        });
      } catch (cause) {
        failedCount += 1;
        if (!firstError) firstError = errorMessage(cause);
      }
    }

    try {
      if (updates.length > 0) {
        await callBe(AnySchema, "wordpress/publishes/sync", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ updates }),
        });
        onRefresh();
      }
      if (updates.length > 0) {
        const parts = [`Đã đồng bộ trạng thái ${updates.length} bài từ WordPress.`];
        if (skippedNoCred > 0) parts.push(`Bỏ qua ${skippedNoCred} bài do chưa kết nối tài khoản site trên máy này.`);
        if (failedCount > 0) parts.push(`${failedCount} bài gặp lỗi khi kiểm tra.`);
        setSyncNotice(parts.join(" "));
      } else if (skippedNoCred > 0 && failedCount === 0) {
        setSyncError("Chưa có tài khoản WordPress nào được kết nối trên máy này cho các bài đang hiển thị. Hãy sang tab Danh sách Website để kết nối.");
      } else if (firstError) {
        setSyncError(firstError);
      }
    } catch (cause) {
      setSyncError(errorMessage(cause));
    } finally {
      setSyncingAll(false);
      setSyncingRowId(null);
    }
  }

  async function handleCopyUrl(rec: WpPublishRecord) {
    const target = rec.liveUrl || rec.editUrl;
    try {
      await navigator.clipboard.writeText(target);
      setCopiedId(rec.id);
      setTimeout(() => setCopiedId((cur) => (cur === rec.id ? null : cur)), 2000);
    } catch {
      setSyncError("Trình duyệt không cho phép copy tự động.");
    }
  }

  async function handleDeleteRecord() {
    if (!deletingRecord) return;
    setDeleting(true);
    setSyncError(null);
    try {
      await callBe(AnySchema, `wordpress/publishes/${deletingRecord.id}`, { method: "DELETE" });
      setDeletingRecord(null);
      onRefresh();
    } catch (cause) {
      setSyncError(errorMessage(cause));
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="card flex flex-col gap-4" aria-label="Danh sách bài đã đẩy lên WordPress">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <input
            type="search"
            className={`${field} min-w-[220px] max-w-xs flex-1`}
            value={searchInput}
            onChange={(e) => onSearchInput(e.target.value)}
            placeholder="Tìm tiêu đề, từ khóa, slug, website…"
            aria-label="Tìm bài đã đẩy"
          />
          <select
            className={`${field} field-auto`}
            value={filterSiteId}
            onChange={(e) => onFilterSiteId(e.target.value)}
            aria-label="Lọc theo website"
          >
            <option value="">Tất cả website</option>
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name} ({WP_ROLE_LABEL[site.role]})
              </option>
            ))}
          </select>
          <select
            className={`${field} field-auto`}
            value={filterStatus}
            onChange={(e) => onFilterStatus(e.target.value as "" | WpPostStatus)}
            aria-label="Lọc theo trạng thái trên WordPress"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="draft">Bản nháp</option>
            <option value="publish">Đã xuất bản</option>
            <option value="pending">Chờ duyệt</option>
            <option value="future">Hẹn giờ đăng</option>
            <option value="trash">Trong thùng rác</option>
            <option value="deleted">Đã xóa trên WP</option>
          </select>
        </div>

        <button
          type="button"
          className={primary}
          disabled={syncingAll || items.length === 0}
          onClick={() => void syncRecords(items)}
        >
          {syncingAll ? "Đang đồng bộ…" : "Đồng bộ trạng thái từ WP"}
        </button>
      </div>

      {syncNotice && (
        <p role="status" className="rounded-lg bg-ok/8 px-3 py-2 text-sm text-ok">
          {syncNotice}
        </p>
      )}
      {syncError && <Problem message={syncError} />}
      {error && <Problem message={error} retry={onRefresh} />}

      {loading && !data ? (
        <div className="flex items-center gap-2 py-8 text-sm text-muted">
          <Spinner label="Đang tải danh sách bài đã đẩy" />
          <span>Đang tải danh sách bài đã đẩy…</span>
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          title="Chưa có bài viết nào trong danh sách"
          description={
            filterSiteId || filterStatus || searchInput
              ? "Không có bài phù hợp bộ lọc hiện tại. Thử xóa bớt điều kiện lọc."
              : "Mở một bài đã duyệt trong mục Bài viết và đẩy lên WordPress, lịch sử sẽ tự động ghi nhận ở đây."
          }
        />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="table w-full">
              <thead>
                <tr>
                  <th>Bài viết &amp; từ khóa</th>
                  <th>Website đích</th>
                  <th>Trạng thái trên WP</th>
                  <th>Lần đẩy / cập nhật</th>
                  <th className="text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const statusMeta = WP_STATUS_META[item.wpStatus];
                  const isLive = item.wpStatus === "publish" && Boolean(item.liveUrl);
                  const hasCred = Boolean(getCred(item.siteUrl));

                  return (
                    <tr key={item.id}>
                      <td className="min-w-[240px]">
                        <div className="flex flex-col gap-1">
                          <Link
                            href={`/writing/${item.articleId}`}
                            className="font-semibold text-text hover:text-accent hover:underline"
                          >
                            {item.articleTitle}
                          </Link>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                            {item.focusKeyword && <span>Từ khóa: {item.focusKeyword}</span>}
                            <span className="tabular-nums">WP #{item.wpPostId}</span>
                          </div>
                        </div>
                      </td>

                      <td className="min-w-[170px]">
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-medium text-text">{item.siteName}</span>
                            <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-muted">
                              {WP_ROLE_LABEL[item.siteRole]}
                            </span>
                          </div>
                          <span className="text-xs text-muted">
                            {item.categoryName ? `Chuyên mục: ${item.categoryName}` : new URL(item.siteUrl).hostname}
                          </span>
                        </div>
                      </td>

                      <td className="min-w-[155px]">
                        <div className="flex flex-col items-start gap-1">
                          <span className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${statusMeta.className}`}>
                            {statusMeta.label}
                          </span>
                          <span className="text-xs text-muted">
                            {item.lastSyncedAt ? `Đồng bộ: ${formatDateTime(item.lastSyncedAt)}` : "Chưa đồng bộ"}
                          </span>
                        </div>
                      </td>

                      <td className="min-w-[155px] text-xs text-muted">
                        <div className="flex flex-col gap-0.5 tabular-nums">
                          <span className="text-text">{formatDateTime(item.updatedAt)}</span>
                          {item.pushedBy && <span>Bởi: {item.pushedBy}</span>}
                        </div>
                      </td>

                      <td className="min-w-[270px] text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          <a
                            href={item.editUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`${button} btn-sm`}
                          >
                            Mở sửa WP
                          </a>
                          {isLive && (
                            <a
                              href={item.liveUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`${button} btn-sm`}
                            >
                              Xem bài live
                            </a>
                          )}
                          {(item.liveUrl || item.editUrl) && (
                            <button
                              type="button"
                              className={`${button} btn-sm`}
                              onClick={() => void handleCopyUrl(item)}
                            >
                              {copiedId === item.id ? "Đã copy" : isLive ? "Copy link live" : "Copy link"}
                            </button>
                          )}
                          <button
                            type="button"
                            className={`${button} btn-sm`}
                            disabled={!hasCred || syncingRowId === item.id || syncingAll}
                            title={hasCred ? "Kiểm tra trạng thái mới nhất từ WordPress" : "Cần kết nối tài khoản site này ở tab Danh sách Website"}
                            onClick={() => void syncRecords([item], item.id)}
                          >
                            {syncingRowId === item.id ? "Đang kiểm tra…" : "Đồng bộ"}
                          </button>
                          <button
                            type="button"
                            className={`${button} btn-sm text-danger`}
                            onClick={() => setDeletingRecord(item)}
                          >
                            Gỡ
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            total={data?.total ?? 0}
            page={page}
            pageSize={pageSize}
            onPageChange={onPageChange}
            onPageSizeChange={onPageSizeChange}
          />
        </>
      )}

      {deletingRecord && (
        <Modal
          title="Gỡ bản ghi khỏi lịch sử?"
          description={`Chỉ xóa dòng theo dõi bài #${deletingRecord.wpPostId} trong Tool SEO, không xóa bài viết đang có trên ${deletingRecord.siteName}.`}
          onClose={() => !deleting && setDeletingRecord(null)}
        >
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={button} disabled={deleting} onClick={() => setDeletingRecord(null)}>
              Hủy
            </button>
            <button
              type="button"
              className={`${button} text-danger`}
              disabled={deleting}
              onClick={() => void handleDeleteRecord()}
            >
              {deleting ? "Đang gỡ…" : "Gỡ khỏi danh sách"}
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}

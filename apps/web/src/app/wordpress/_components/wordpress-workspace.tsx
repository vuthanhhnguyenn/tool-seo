"use client"; // Multi-site WordPress management & post-publish tracker

import {
  WpPublishPageSchema,
  WpSiteSchema,
  type WpPostStatus,
  type WpPublishPage,
  type WpSite,
} from "@seo/shared";
import { useCallback, useEffect, useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { useWpSiteCreds } from "@/lib/wp-sites";
import { SlidingTabs } from "../../_components/sliding-tabs";
import { button, primary, Problem, Shell } from "../../_components/ui";
import { SitesTab } from "./sites-tab";
import { PublishesTab } from "./publishes-tab";

const SiteListSchema = z.array(WpSiteSchema);
type TabId = "sites" | "publishes";

export function WordpressWorkspace() {
  const [tab, setTab] = useState<TabId>("sites");
  const [sites, setSites] = useState<WpSite[]>([]);
  const [sitesLoading, setSitesLoading] = useState(true);
  const [sitesError, setSitesError] = useState<string | null>(null);

  const [publishes, setPublishes] = useState<WpPublishPage | null>(null);
  const [pubLoading, setPubLoading] = useState(true);
  const [pubError, setPubError] = useState<string | null>(null);

  // Filters for Tab 2
  const [filterSiteId, setFilterSiteId] = useState("");
  const [filterStatus, setFilterStatus] = useState<"" | WpPostStatus>("");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);

  const [createSiteOpen, setCreateSiteOpen] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const { creds, getCred, saveCred, removeCred } = useWpSiteCreds();

  const triggerRefresh = useCallback(() => {
    setRefreshTick((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    callBe(SiteListSchema, "wordpress/sites")
      .then((data) => {
        if (!cancelled) {
          setSites(data);
          setSitesError(null);
        }
      })
      .catch((cause) => {
        if (!cancelled) setSitesError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setSitesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshTick]);

  useEffect(() => {
    let cancelled = false;
    const qs = new URLSearchParams({
      limit: String(pageSize),
      offset: String(page * pageSize),
    });
    if (filterSiteId) qs.set("siteId", filterSiteId);
    if (filterStatus) qs.set("status", filterStatus);
    if (searchQuery.trim()) qs.set("q", searchQuery.trim());

    callBe(WpPublishPageSchema, `wordpress/publishes?${qs.toString()}`)
      .then((data) => {
        if (!cancelled) {
          setPublishes(data);
          setPubError(null);
        }
      })
      .catch((cause) => {
        if (!cancelled) setPubError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setPubLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [filterSiteId, filterStatus, searchQuery, page, pageSize, refreshTick]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchInput);
      setPage(0);
    }, 280);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const connectedCount = sites.filter((s) => Boolean(getCred(s.siteUrl))).length;
  const totalPublished = publishes?.counts.total ?? sites.reduce((sum, s) => sum + s.publishedCount, 0);

  return (
    <Shell
      title="Quản lý WordPress"
      description="Quản lý danh sách website chính, website vệ tinh và theo dõi toàn bộ bài viết sau khi đẩy lên WordPress."
      actions={
        <>
          <a
            href="/downloads/hupuna-seo-bridge.zip"
            download="hupuna-seo-bridge.zip"
            className={button}
          >
            Tải plugin Bridge (.zip)
          </a>
          <button
            type="button"
            className={primary}
            onClick={() => {
              setTab("sites");
              setCreateSiteOpen(true);
            }}
          >
            Thêm website
          </button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="card flex flex-col gap-1">
          <span className="text-xs text-muted">Tổng website đang quản lý</span>
          <span className="text-2xl font-semibold tabular-nums text-text">{sites.length}</span>
          <span className="text-xs text-muted">
            {sites.filter((s) => s.role === "main").length} web chính · {sites.filter((s) => s.role === "satellite").length} vệ tinh
          </span>
        </div>
        <div className="card flex flex-col gap-1">
          <span className="text-xs text-muted">Đã kết nối trên máy này</span>
          <span className="text-2xl font-semibold tabular-nums text-text">
            {connectedCount}/{sites.length}
          </span>
          <span className="text-xs text-muted">Mật khẩu ứng dụng giữ riêng ở trình duyệt</span>
        </div>
        <div className="card flex flex-col gap-1">
          <span className="text-xs text-muted">Tổng bài đã đẩy</span>
          <span className="text-2xl font-semibold tabular-nums text-text">{totalPublished}</span>
          <span className="text-xs text-muted">Lưu chung cho toàn đội ngũ</span>
        </div>
        <div className="card flex flex-col gap-1">
          <span className="text-xs text-muted">Trạng thái bài trên WP</span>
          <span className="text-2xl font-semibold tabular-nums text-ok">
            {publishes?.counts.publish ?? 0} đã đăng
          </span>
          <span className="text-xs text-muted">{publishes?.counts.draft ?? 0} bản nháp đang chờ duyệt</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <SlidingTabs
          label="Chuyển mục quản lý WordPress"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "sites", label: "Danh sách Website", badge: sites.length, badgeLabel: `${sites.length} website` },
            { id: "publishes", label: "Bài đã đẩy", badge: totalPublished, badgeLabel: `${totalPublished} bài đã đẩy` },
          ]}
        />
      </div>

      {sitesError && <Problem message={sitesError} retry={triggerRefresh} />}

      {tab === "sites" ? (
        <SitesTab
          sites={sites}
          loading={sitesLoading}
          creds={creds}
          createOpen={createSiteOpen}
          onCloseCreate={() => setCreateSiteOpen(false)}
          onSaveCred={saveCred}
          onRemoveCred={removeCred}
          onChanged={triggerRefresh}
          onViewSitePublishes={(siteId) => {
            setFilterSiteId(siteId);
            setFilterStatus("");
            setPage(0);
            setTab("publishes");
          }}
        />
      ) : (
        <PublishesTab
          sites={sites}
          data={publishes}
          loading={pubLoading}
          error={pubError}
          filterSiteId={filterSiteId}
          filterStatus={filterStatus}
          searchInput={searchInput}
          page={page}
          pageSize={pageSize}
          getCred={getCred}
          onFilterSiteId={(next) => {
            setFilterSiteId(next);
            setPage(0);
          }}
          onFilterStatus={(next) => {
            setFilterStatus(next);
            setPage(0);
          }}
          onSearchInput={setSearchInput}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setPageSize(next);
            setPage(0);
          }}
          onRefresh={triggerRefresh}
        />
      )}
    </Shell>
  );
}

"use client";

import { SiteImageStatusSchema, type SiteImageStatus } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { syncSiteImages } from "@/lib/site-images";
import { button, Problem } from "../../../_components/ui";

/** Brings the website's own pictures into the tool through this browser. */
export function SiteImageSync({ disabled, onDone }: { disabled: boolean; onDone: () => void }) {
  const [status, setStatus] = useState<SiteImageStatus | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let left = false;
    callBe(SiteImageStatusSchema, "image-sources/site/status")
      .then((next) => { if (!left) setStatus(next); })
      .catch(() => undefined);
    return () => { left = true; };
  }, []);

  async function sync(siteUrl: string) {
    setPercent(0);
    setError(null);
    try {
      setStatus(await syncSiteImages(siteUrl, setPercent));
      onDone();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setPercent(null);
    }
  }

  if (!status) return null;
  const site = new URL(status.siteUrl).hostname;
  return (
    <div className="flex flex-col gap-2 text-sm text-muted">
      <div className="flex flex-wrap items-center gap-2">
        <p role="status">
          {percent !== null
            ? `Đang lấy ảnh từ ${site}: ${percent}%. Giữ trang này mở.`
            : status.syncedAt
              ? `Có ${status.count.toLocaleString("vi-VN")} ảnh của ${site}, lấy ngày ${new Date(status.syncedAt).toLocaleDateString("vi-VN")}.`
              : `Chưa lấy ảnh của ${site}. Bấm một lần, mất khoảng một phút, để tìm được ảnh sản phẩm thật.`}
        </p>
        <button type="button" className={`${button} btn-sm`} disabled={disabled || percent !== null} onClick={() => void sync(status.siteUrl)}>
          {status.syncedAt ? "Cập nhật ảnh" : "Lấy ảnh từ website"}
        </button>
      </div>
      {error && <Problem message={error} />}
    </div>
  );
}

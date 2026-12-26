"use client"; // the whole article with its pictures in place, before it is pasted into WordPress

import { ExportPackageSchema } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { Problem } from "../../../_components/ui";
import { Modal } from "../../../_components/modal";
import { SlidingTabs } from "../../../_components/sliding-tabs";
import { previewPage } from "../_utils/preview-page";

type Width = "desktop" | "phone";

/** `settle` saves what is still being typed, so the preview is never older than the text on screen. */
export function ArticlePreview({ articleId, sections, settle, onClose }: {
  articleId: number; sections: { heading: string }[]; settle: () => Promise<number | null>; onClose: () => void;
}) {
  const [page, setPage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState<Width>("desktop");

  useEffect(() => {
    let left = false;
    (async () => {
      try {
        if (await settle() === null) throw new Error("Chưa lưu được bài. Hãy thử lưu lại.");
        const pack = await callBe(ExportPackageSchema, `writing/articles/${articleId}/export?preview=true`);
        if (!left) setPage(previewPage(articleId, pack, sections));
      } catch (cause) {
        if (!left) setError(errorMessage(cause));
      }
    })();
    return () => { left = true; };
    // Built once per opening: closing and opening again shows later changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal full title="Xem trước bài viết" description="Chữ và ảnh đúng vị trí khi dán vào WordPress. Phông chữ, màu sẽ theo giao diện website." onClose={onClose}>
      <div className="mt-4 flex min-h-0 flex-1 flex-col gap-3">
        <SlidingTabs as="links" className="self-start" label="Cỡ màn hình" value={width} onChange={setWidth}
          tabs={[{ id: "desktop", label: "Máy tính" }, { id: "phone", label: "Điện thoại" }]} />
        {error && <Problem message={error} />}
        {!page && !error && <div role="status" aria-label="Đang tải bản xem trước" className="skeleton min-h-0 w-full flex-1" />}
        {/* No scripts run inside; same-origin only so the pictures load with the user's session. */}
        {page && <iframe title="Bản xem trước bài viết" sandbox="allow-same-origin allow-popups" srcDoc={page}
          className={`mx-auto min-h-0 w-full flex-1 rounded-lg border border-line ${width === "phone" ? "max-w-[390px]" : ""}`} />}
      </div>
    </Modal>
  );
}

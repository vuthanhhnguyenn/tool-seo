"use client";

import { useRef, useState, type ReactNode } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, primary } from "../../../_components/ui";
import { afterCompareSave, peerIndex, type ReadingAnchor } from "../_utils/compare";

type Variant = { articleId: number; label: string; mock?: boolean };

type CompareProps = {
  variants: readonly Variant[];
  viewedId: number;
  selectedId: number | null;
  approvedId: number | null;
  disabled?: boolean;
  flush: () => Promise<boolean>;
  getReadingAnchor: () => ReadingAnchor | null;
  onView: (articleId: number, anchor: ReadingAnchor | null) => void | Promise<void>;
  onSelect: (articleId: number, confirmUnapprove: boolean) => void | Promise<void>;
  sideBySide?: { open: boolean; toggle: () => void | Promise<void> };
};

export function VariantCompare({
  variants, viewedId, selectedId, approvedId, disabled, flush, getReadingAnchor, onView, onSelect, sideBySide,
}: CompareProps) {
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => void | Promise<void>) {
    if (lock.current || disabled) return;
    lock.current = true;
    setPending(true);
    setError("");
    try {
      if (!(await afterCompareSave(flush, action))) setError("Chưa lưu được bài. Hãy thử lưu lại.");
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      lock.current = false;
      setPending(false);
    }
  }

  function selectViewed() {
    if (lock.current || disabled) return;
    const confirmUnapprove = approvedId !== null && approvedId !== viewedId;
    if (confirmUnapprove && !window.confirm("Đổi bản được chọn sẽ hủy duyệt bản hiện tại. Bạn có muốn tiếp tục?")) return;
    void run(() => onSelect(viewedId, confirmUnapprove));
  }

  if (variants.length === 0) return null;
  return (
    <section aria-label="Các bản viết" className="grid min-w-0 gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {variants.map(({ articleId, label, mock }) => (
          <button
            key={articleId}
            type="button"
            aria-pressed={articleId === viewedId}
            disabled={disabled || pending}
            className={`${button} h-auto min-h-9 flex-wrap gap-1.5 [overflow-wrap:anywhere] aria-pressed:border-accent`}
            onClick={() => {
              if (articleId === viewedId) return;
              const anchor = getReadingAnchor();
              void run(() => onView(articleId, anchor));
            }}
          >
            {label}
            {mock && <span className="badge badge-orange">Giả lập</span>}
            {articleId === selectedId && <span className="badge badge-accent">Đã chọn</span>}
            {articleId === approvedId && <span className="badge badge-blue">Đã duyệt</span>}
            {articleId === viewedId && <span className="badge">Đang xem</span>}
          </button>
        ))}
        {sideBySide && (
          <button type="button" className={button} aria-pressed={sideBySide.open}
            disabled={disabled || pending} onClick={() => void run(sideBySide.toggle)}>
            So sánh hai bản
          </button>
        )}
        {viewedId !== selectedId && variants.some(({ articleId }) => articleId === viewedId) && (
          <button type="button" className={primary} disabled={disabled || pending} onClick={selectViewed}>
            Chọn bản này
          </button>
        )}
      </div>
      {pending && <p role="status" className="text-sm text-muted">Đang lưu và cập nhật…</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </section>
  );
}

type CompareSectionProps = {
  sectionId: string;
  peerLabel?: string;
  peerSections: readonly { sectionId: string; heading: string; text: string }[];
  children: ReactNode;
};

export function CompareSection({ sectionId, peerLabel, peerSections, children }: CompareSectionProps) {
  const peer = peerSections[peerIndex(peerSections.map((section) => section.sectionId), sectionId)];
  return (
    <div className={peerLabel ? "grid min-w-0 gap-4 @[1280px]/reading-editor:grid-cols-2" : "min-w-0"}>
      <div className="min-w-0">{children}</div>
      {peerLabel && <section aria-label={peerLabel} className="hidden min-w-0 border-l border-line pl-4 [overflow-wrap:anywhere] @[1280px]/reading-editor:block">
        <p className="text-sm text-muted">{peerLabel}</p>
        {peer ? (
          <>
            <h2 className="mb-2 text-lg font-semibold">{peer.heading}</h2>
            <p className="whitespace-pre-wrap">{peer.text}</p>
          </>
        ) : <p className="text-sm text-muted">Bản này thiếu mục tương ứng.</p>}
      </section>}
    </div>
  );
}

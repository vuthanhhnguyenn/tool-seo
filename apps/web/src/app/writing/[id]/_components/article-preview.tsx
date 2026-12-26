"use client"; // the whole article as readers of the website will see it, beside its outline

import { ExportPackageSchema, type ArticleDetail, type ExportPackage } from "@seo/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { Problem } from "../../../_components/ui";
import { SlidingTabs } from "../../../_components/sliding-tabs";
import { packContents } from "../_utils/pack-contents";
import { contentsLabel, headingId, outlineOf, previewBody, previewPage } from "../_utils/preview-page";
import { notOnWebsite } from "../_utils/website-images";
import { PAGE_PARTS, scrollToPart } from "./page-tabs";

type Width = "desktop" | "phone";
const NO_SECTIONS: { heading: string }[] = [];
const INDENT = { 1: "", 2: "pl-3", 3: "pl-8" } as const;

/** `settle` saves what is still being typed, so the preview is never older than the text on screen. */
export function ArticlePreview({ detail, settle }: { detail: ArticleDetail; settle: () => Promise<number | null> }) {
  const [loaded, setLoaded] = useState<{ of: ArticleDetail; pack: ExportPackage } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [width, setWidth] = useState<Width>("desktop");
  const [near, setNear] = useState(false);
  const box = useRef<HTMLElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const save = useRef(settle);
  useEffect(() => { save.current = settle; });

  useEffect(() => {
    // Read only when someone looks at it: most visits to this page never get here.
    const watcher = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting));
    if (box.current) watcher.observe(box.current);
    return () => watcher.disconnect();
  }, []);

  const stale = loaded?.of !== detail;
  useEffect(() => {
    if (!near || !stale) return;
    let left = false;
    // Several saves in a row, such as pictures being accepted, need one reading.
    const timer = setTimeout(async () => {
      try {
        if (await save.current() === null) throw new Error("Chưa lưu được bài. Hãy thử lưu lại.");
        const pack = await callBe(ExportPackageSchema, `writing/articles/${detail.id}/export?preview=true`);
        if (left) return;
        setLoaded({ of: detail, pack });
        setError(null);
      } catch (cause) {
        if (!left) setError(errorMessage(cause));
      }
    }, 300);
    return () => { left = true; clearTimeout(timer); };
  }, [near, stale, detail]);

  const sections = detail.draft?.draft.sections ?? NO_SECTIONS;
  const pack = loaded?.pack;
  const body = useMemo(() => (pack ? previewBody(detail.id, pack, sections) : ""), [detail.id, pack, sections]);
  const page = useMemo(() => previewPage(body), [body]);
  const outline = useMemo(() => outlineOf(body), [body]);
  const sum = (key: "images" | "tables" | "lists") => outline.reduce((total, row) => total + row[key], 0);
  const has = pack && packContents(pack);
  const pending = detail.images.filter((image) => image.pending && image.selected !== false).length;
  const waiting = pack ? notOnWebsite(pack.images).length : 0;

  function jump(index: number) {
    const inside = frame.current?.contentWindow;
    const heading = inside?.document.getElementById(headingId(index));
    // Not scrollIntoView: that would move the page around the preview too.
    if (inside && heading) inside.scrollTo({ top: heading.getBoundingClientRect().top + inside.scrollY - 12 });
  }

  return (
    <section ref={box} id={PAGE_PARTS.preview} className="page-part card flex min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="part-title">Xem trước</h2>
        <SlidingTabs as="links" className="max-sm:w-full" label="Cỡ màn hình" value={width} onChange={setWidth}
          tabs={[{ id: "desktop", label: "Máy tính" }, { id: "phone", label: "Điện thoại" }]} />
      </div>
      <p className="max-w-[70ch] text-sm text-muted">Bài hiển thị theo cỡ chữ, độ rộng và kiểu bảng của hupuna.com, chỉ phông chữ hơi khác. Bấm một mục để tới đúng chỗ đó.</p>
      {error && <Problem message={error} />}
      {!pack && !error && <div role="status" aria-label="Đang tải bản xem trước" className="skeleton h-[80dvh] w-full" />}
      {pack && has && (
        <>
          <p className="text-sm">
            {outline.filter((row) => row.level === 2).length} mục H2, {outline.filter((row) => row.level === 3).length} mục H3, {sum("images")} ảnh, {sum("tables")} bảng, {sum("lists")} danh sách, {has.internal} link nội bộ, {has.external} link ngoài
          </p>
          {pending > 0 && (
            <p role="status" className="text-sm text-warn">
              {pending} ảnh đang chờ duyệt nên chưa hiện trong bài. <button type="button" className="text-link" onClick={() => scrollToPart("images")}>Duyệt ảnh</button>
            </p>
          )}
          {waiting > 0 && (
            <p role="status" className="text-sm text-warn">
              {waiting} ảnh chưa có trên website nên dán vào WordPress sẽ không thấy. <button type="button" className="text-link" onClick={() => scrollToPart("publish")}>Đưa ảnh lên trước khi copy</button>
            </p>
          )}
          <div className="grid min-w-0 gap-4 xl:grid-cols-[17rem_minmax(0,1fr)]">
            <nav aria-label="Cấu trúc bài" className="max-h-60 overflow-y-auto xl:max-h-[80dvh]">
              <ol className="flex flex-col">
                {outline.map((row, index) => (
                  <li key={index} className={INDENT[row.level]}>
                    <button type="button" className="flex w-full flex-col rounded-md px-2 py-1.5 text-left text-sm hover:bg-raised" onClick={() => jump(index)}>
                      <span className={row.level === 3 ? "" : "font-medium"}><span className="text-xs text-muted">H{row.level}</span> {row.text}</span>
                      {contentsLabel(row) && <span className="text-xs text-muted">{contentsLabel(row)}</span>}
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
            {/* No scripts run inside; same-origin only so the pictures load with the user's session. */}
            <iframe ref={frame} title="Bản xem trước bài viết" sandbox="allow-same-origin allow-popups" srcDoc={page}
              className={`mx-auto h-[80dvh] w-full rounded-lg border border-line ${width === "phone" ? "max-w-[390px]" : ""}`} />
          </div>
        </>
      )}
    </section>
  );
}

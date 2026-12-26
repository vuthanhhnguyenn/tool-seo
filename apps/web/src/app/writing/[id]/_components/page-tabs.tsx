"use client"; // where you are on the reading page, and the quick way to its other parts

import { useEffect, useRef, useState } from "react";
import { SlidingTabs } from "../../../_components/sliding-tabs";

export const PAGE_PARTS = { article: "part-of-page-article", images: "part-of-page-images", preview: "part-of-page-preview", publish: "part-of-page-publish" } as const;
export type PagePart = keyof typeof PAGE_PARTS;

const ORDER: PagePart[] = ["article", "images", "preview", "publish"];
/** A part counts as reached once its top is in the upper third of the window. */
const REACHED = 0.35;

export function scrollToPart(part: PagePart) {
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(PAGE_PARTS[part])?.scrollIntoView({ behavior: smooth ? "smooth" : "instant", block: "start" });
}

/** Keeps its own state, so scrolling never redraws the article. */
export function PageTabs({ images }: { images: string }) {
  const [part, setPart] = useState<PagePart>("article");
  const jumping = useRef(0);

  useEffect(() => {
    let frame = 0;
    const read = () => {
      frame = 0;
      if (Date.now() < jumping.current) return;
      const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4 && window.scrollY > 0;
      const reached = ORDER.filter((id) => (document.getElementById(PAGE_PARTS[id])?.getBoundingClientRect().top ?? Infinity) < window.innerHeight * REACHED);
      setPart(atEnd ? "publish" : reached.at(-1) ?? "article");
    };
    const onScroll = () => { frame ||= requestAnimationFrame(read); };
    const onEnd = () => { jumping.current = 0; };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", onEnd);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", onEnd);
    };
  }, []);

  return (
    <SlidingTabs
      as="links"
      className="page-tabs"
      label="Các phần của trang"
      value={part}
      tabs={[{ id: "article", label: "Bài viết" }, { id: "images", label: "Ảnh", badge: images || undefined }, { id: "preview", label: "Xem trước" }, { id: "publish", label: "Đăng bài" }]}
      onChange={(next) => {
        // The thumb goes straight to the chosen part, not through the ones passed on the way.
        jumping.current = Date.now() + 1200;
        setPart(next);
        scrollToPart(next);
      }}
    />
  );
}

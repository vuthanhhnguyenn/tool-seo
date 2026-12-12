"use client"; // highlights the current section and slides the highlight between items
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";

const GROUPS = [{label:"TỔNG QUAN",items:[{href:"/",label:"Tổng quan",icon:"M3 11l9-8 9 8v10h-6v-6H9v6H3z"}]},{label:"TỪ KHÓA",items:[{href:"/research",label:"Nghiên cứu từ khóa",icon:"M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5"}]},{label:"NỘI DUNG",items:[{href:"/writing/new",label:"Viết bài",icon:"M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z"},{href:"/writing",label:"Bài viết",icon:"M6 4h12M6 8h12M6 12h8M6 16h12M4 4h.01M4 8h.01M4 12h.01M4 16h.01"}]},{label:"ĐỐI THỦ",items:[{href:"/competitors",label:"Nghiên cứu đối thủ",icon:"M3 17l6-6 4 4 8-9m0 0h-6m6 0v6"}]},{label:"HỆ THỐNG",items:[{href:"/data",label:"Website",icon:"M4 20V10m6 10V4m6 16v-7m4 7H2"},{href:"/rules",label:"Quản lý Rule",icon:"M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"}]}];

function isActive(href: string, path: string): boolean {
  if (href === "/") return path === "/";
  if (href === "/writing") return path === "/writing";
  return path.startsWith(href);
}

export function Sidebar() {
  const path = usePathname();
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ y: number; h: number } | null>(null);
  const [ready, setReady] = useState(false);

  // The pill is one element that glides to the active link, so moving between pages animates instead of jumping.
  useLayoutEffect(() => {
    const link = box.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!link) {
      setPill(null);
      return;
    }
    setPill({ y: link.offsetTop, h: link.offsetHeight });
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, [path]);

  if (path === "/login") return null;
  return (
    <nav aria-label="Điều hướng chính" className="nav-shell flex shrink-0 flex-col gap-4 p-3 md:sticky md:top-0 md:h-screen md:w-64 md:overflow-y-auto md:p-4">
      <p className="mb-1 hidden px-2 text-xl font-semibold italic text-white md:block">
        Hupuna <span className="font-normal not-italic text-sky-300">SEO</span>
      </p>
      <div ref={box} className="relative flex flex-wrap gap-2 md:flex-col md:gap-4">
        {pill && (
          <span
            aria-hidden="true"
            className="nav-pill hidden md:block"
            data-ready={ready}
            style={{ transform: `translateY(${pill.y}px)`, height: pill.h }}
          />
        )}
        {GROUPS.map((group, gi) => (
          <div key={group.label} className="nav-group flex gap-1 md:flex-col" style={{ animationDelay: `${gi * 60}ms` }}>
            <p className="hidden px-2 text-xs font-semibold tracking-[0.14em] text-white/50 md:block">{group.label}</p>
            {group.items.map((item) => {
              const active = isActive(item.href, path);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  aria-label={item.label}
                  title={item.label}
                  className={`nav-link relative z-10 flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${
                    active ? "bg-white/15 font-semibold text-white md:bg-transparent" : "text-white/75 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true">
                    <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <span className="hidden md:inline">{item.label}</span>
                </Link>
              );
            })}
          </div>
        ))}
      </div>
    </nav>
  );
}

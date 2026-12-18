"use client"; // Tracks the route and controls the mobile navigation menu.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const GROUPS = [
  {
    label: "Tổng quan",
    items: [
      { href: "/", label: "Tổng quan", icon: "M3 11l9-8 9 8v10h-6v-6H9v6H3z" },
      { href: "/pipeline", label: "Quy trình SEO", icon: "M4 6h5v5H4zM15 6h5v5h-5zM9 8.5h6M15 15h5v5h-5zM17.5 11v4" },
    ],
  },
  {
    label: "Từ khóa",
    items: [
      { href: "/research", label: "Nghiên cứu từ khóa", icon: "M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5" },
    ],
  },
  {
    label: "Nội dung",
    items: [
      { href: "/writing/new", label: "Viết bài", icon: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" },
      { href: "/writing", label: "Bài viết", icon: "M6 4h12M6 8h12M6 12h8M6 16h12M4 4h.01M4 8h.01M4 12h.01M4 16h.01" },
      { href: "/writing/batches", label: "Viết theo lô", icon: "M4 6h16M4 12h16M4 18h16" },
      { href: "/images", label: "Thư viện ảnh AI", icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01" },
    ],
  },
  {
    label: "Đối thủ",
    items: [
      { href: "/competitors", label: "Nghiên cứu đối thủ", icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6" },
    ],
  },
  {
    label: "Hệ thống",
    items: [
      { href: "/data", label: "Website", icon: "M4 20V10m6 10V4m6 16v-7m4 7H2" },
      { href: "/rules", label: "Quản lý Rule", icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 013 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" },
    ],
  },
];

const HREFS = GROUPS.flatMap((group) => group.items.map((item) => item.href));

/** Only the longest matching href is active, so a nested page never lights its parent too. */
export function isActive(href: string, path: string): boolean {
  if (href === "/") return path === "/";
  const own = (h: string) => path === h || path.startsWith(h + "/");
  const best = HREFS.filter(own).sort((a, b) => b.length - a.length)[0];
  return best === href;
}

export function Sidebar() {
  const path = usePathname();
  const [openPath, setOpenPath] = useState<string | null>(null);
  const mobileOpen = openPath === path;

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenPath(null);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, []);

  if (path === "/login") return null;

  return (
    <>
      <header className="nav-mobile-header flex h-14 shrink-0 items-center justify-between px-4 lg:hidden">
        <Link href="/" className="text-base font-semibold text-white" aria-label="Hupuna SEO, trang tổng quan">
          Hupuna <span className="text-sky-300">SEO</span>
        </Link>
        <button
          type="button"
          className="nav-menu-button"
          aria-expanded={mobileOpen}
          aria-controls="primary-navigation"
          aria-label={mobileOpen ? "Đóng điều hướng" : "Mở điều hướng"}
          onClick={() => setOpenPath((current) => current === path ? null : path)}
        >
          <span aria-hidden="true">{mobileOpen ? "×" : "☰"}</span>
        </button>
      </header>

      {mobileOpen && <button type="button" className="nav-backdrop lg:hidden" aria-label="Đóng điều hướng" onClick={() => setOpenPath(null)} />}

      <nav
        id="primary-navigation"
        aria-label="Điều hướng chính"
        className={`nav-shell ${mobileOpen ? "nav-mobile-open flex" : "nav-mobile-closed hidden"} w-full shrink-0 flex-col lg:sticky lg:top-0 lg:h-dvh lg:w-56 lg:overflow-y-auto lg:flex`}
      >
        <Link href="/" className="mb-5 hidden px-3 pt-2 text-lg font-semibold text-white lg:block" aria-label="Hupuna SEO, trang tổng quan">
          Hupuna <span className="text-sky-300">SEO</span>
        </Link>
        <div className="flex flex-col gap-5 p-3 lg:gap-4 lg:p-2 xl:p-4">
          {GROUPS.map((group) => (
            <section key={group.label} aria-label={group.label} className="flex flex-col gap-1.5">
              <h2 className="nav-group-label px-3 text-xs font-semibold uppercase tracking-[0.12em] text-white/55">
                {group.label}
              </h2>
              {group.items.map((item) => {
                const active = isActive(item.href, path);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    title={item.label}
                    className={`nav-link flex min-h-11 items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${active ? "nav-active font-semibold" : "text-white/75 hover:bg-white/10 hover:text-white"}`}
                  >
                    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden="true" className="shrink-0">
                      <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span className="nav-link-label">{item.label}</span>
                  </Link>
                );
              })}
            </section>
          ))}
        </div>
      </nav>
    </>
  );
}

"use client"; // Dual-rail navigation: tool switcher rail + collapsible tool menu panel.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";

const THEME_KEY = "hupuna-theme";
const THEME_EVENT = "hupuna-theme-change";

function subscribeTheme(onChange: () => void) {
  window.addEventListener(THEME_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(THEME_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function getThemeSnapshot(): "light" | "dark" {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function getServerThemeSnapshot(): "light" | "dark" {
  return "light";
}

function toggleThemeValue() {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  if (next === "dark") {
    document.documentElement.dataset.theme = "dark";
  } else {
    delete document.documentElement.dataset.theme;
  }
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // Ignore storage errors in restricted contexts
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

type NavItem = { href: string; label: string; icon: string };
type NavGroup = { label: string; items: NavItem[] };

type ToolWorkspace = {
  id: "home" | "seo" | "images";
  shortLabel: string;
  title: string;
  subtitle: string;
  href: string;
  icon: string;
  groups: NavGroup[];
};

const WORKSPACES: ToolWorkspace[] = [
  {
    id: "home",
    shortLabel: "Trang chủ",
    title: "Hupuna Studio",
    subtitle: "Tổng quan toàn bộ công cụ",
    href: "/",
    icon: "M3 11l9-8 9 8v10h-6v-6H9v6H3z",
    groups: [
      {
        label: "Tổng quan",
        items: [
          { href: "/", label: "Trang chủ Studio", icon: "M3 11l9-8 9 8v10h-6v-6H9v6H3z" },
        ],
      },
      {
        label: "Không gian công cụ",
        items: [
          { href: "/seo", label: "SEO & Nội dung", icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6" },
          { href: "/pipeline", label: "Quy trình SEO", icon: "M4 6h5v5H4zM15 6h5v5h-5zM9 8.5h6M15 15h5v5h-5zM17.5 11v4" },
          { href: "/images", label: "Thư viện ảnh AI", icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01" },
        ],
      },
    ],
  },
  {
    id: "seo",
    shortLabel: "SEO",
    title: "SEO & Nội dung",
    subtitle: "Từ khóa, đối thủ, viết bài",
    href: "/seo",
    icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6",
    groups: [
      {
        label: "Tổng quan",
        items: [
          { href: "/seo", label: "Bảng điều khiển SEO", icon: "M4 5h6v6H4zM14 5h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z" },
          { href: "/pipeline", label: "Quy trình SEO", icon: "M4 6h5v5H4zM15 6h5v5h-5zM9 8.5h6M15 15h5v5h-5zM17.5 11v4" },
        ],
      },
      {
        label: "Nghiên cứu",
        items: [
          { href: "/research", label: "Nghiên cứu từ khóa", icon: "M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5" },
          { href: "/competitors", label: "Nghiên cứu đối thủ", icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6" },
        ],
      },
      {
        label: "Nội dung",
        items: [
          { href: "/writing/new", label: "Viết bài", icon: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" },
          { href: "/writing", label: "Bài viết", icon: "M6 4h12M6 8h12M6 12h8M6 16h12M4 4h.01M4 8h.01M4 12h.01M4 16h.01" },
          { href: "/templates", label: "Khung bài & Phiếu", icon: "M4 4h16v5H4zM4 13h7v7H4zM15 13h5M15 17h5" },
          { href: "/writing/batches", label: "Viết theo lô", icon: "M4 6h16M4 12h16M4 18h16" },
          { href: "/wordpress", label: "Quản lý WordPress", icon: "M12 3a9 9 0 100 18 9 9 0 000-18zM3.6 9h16.8M3.6 15h16.8M12 3a14 14 0 010 18M12 3a14 14 0 000 18" },
          { href: "/my-assistant", label: "Trợ lý riêng", icon: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5" },
        ],
      },
      {
        label: "Hệ thống",
        items: [
          { href: "/data", label: "Website & Dữ liệu", icon: "M4 20V10m6 10V4m6 16v-7m4 7H2" },
          { href: "/ai-settings", label: "Quản trị AI", icon: "M15 7a4 4 0 11-3.9 5H8v3H5v3H2v-3l7.2-7.2A4 4 0 0115 7zm0 3h.01" },
          { href: "/rules", label: "Quản lý Rule", icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 013 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" },
        ],
      },
    ],
  },
  {
    id: "images",
    shortLabel: "Hình ảnh",
    title: "Hình ảnh AI",
    subtitle: "Tạo & quản lý ảnh sản phẩm",
    href: "/images",
    icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01",
    groups: [
      {
        label: "Công cụ ảnh",
        items: [
          { href: "/images", label: "Thư viện ảnh AI", icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01" },
        ],
      },
    ],
  },
];

const HREFS = Array.from(
  new Set(WORKSPACES.flatMap((ws) => ws.groups.flatMap((g) => g.items.map((item) => item.href)))),
);

/** Only the longest matching href is active, so a nested page never lights its parent too. */
export function isActive(href: string, path: string): boolean {
  if (href === "/") return path === "/";
  const own = (h: string) => path === h || path.startsWith(h + "/");
  const best = HREFS.filter(own).sort((a, b) => b.length - a.length)[0];
  return best === href;
}

function workspaceForPath(path: string): ToolWorkspace["id"] {
  if (path === "/") return "home";
  if (path === "/images" || path.startsWith("/images/")) return "images";
  return "seo";
}

export function Sidebar() {
  const path = usePathname();
  const theme = useSyncExternalStore(subscribeTheme, getThemeSnapshot, getServerThemeSnapshot);
  const isDark = theme === "dark";
  const [openPath, setOpenPath] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [selectedTool, setSelectedTool] = useState<{ path: string; id: ToolWorkspace["id"] } | null>(null);
  const mobileOpen = openPath === path;

  const activeToolId = selectedTool?.path === path ? selectedTool.id : workspaceForPath(path);
  const activeWorkspace = WORKSPACES.find((w) => w.id === activeToolId) ?? WORKSPACES[1];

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
      {/* Mobile top bar */}
      <header className="nav-mobile-header flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface px-4 lg:hidden">
        <Link href="/" className="flex items-center gap-2 text-base font-semibold text-text" aria-label="Hupuna Studio, trang chủ">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-xs font-semibold text-on-accent ">
            HP
          </span>
          <span>
            Hupuna <span className="text-accent">AI</span>
          </span>
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleThemeValue}
            title={isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
            aria-label={isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
            className="nav-menu-button text-text"
          >
            {isDark ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M21 12.79A9 9 0 1111.21 3a7 7 0 009.79 9.79z" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className="nav-menu-button text-text"
            aria-expanded={mobileOpen}
            aria-controls="primary-navigation"
            aria-label={mobileOpen ? "Đóng điều hướng" : "Mở điều hướng"}
            onClick={() => setOpenPath((current) => (current === path ? null : path))}
          >
            <span aria-hidden="true">{mobileOpen ? "×" : "☰"}</span>
          </button>
        </div>
      </header>

      {mobileOpen && (
        <button
          type="button"
          className="nav-backdrop lg:hidden"
          aria-label="Đóng điều hướng"
          onClick={() => setOpenPath(null)}
        />
      )}

      <nav
        id="primary-navigation"
        aria-label="Điều hướng chính"
        className={`nav-shell ${mobileOpen ? "nav-mobile-open flex" : "nav-mobile-closed hidden"} shrink-0 bg-surface lg:sticky lg:top-0 lg:flex lg:h-dvh`}
      >
        {/* Rail 1: Tool Switcher */}
        <div className="flex w-[76px] shrink-0 flex-col items-center border-r border-line bg-surface py-3">
          <Link
            href="/"
            aria-label="Hupuna AI Studio"
            className="mb-4 hidden h-10 w-10 items-center justify-center rounded-xl bg-accent text-sm font-semibold tracking-tight text-on-accent transition-transform hover:scale-[1.03] lg:flex"
          >
            HP
          </Link>

          <div className="flex w-full flex-col items-center gap-1.5 px-1.5">
            {WORKSPACES.map((ws) => {
              const selected = ws.id === activeWorkspace.id;
              return (
                <Link
                  key={ws.id}
                  href={ws.href}
                  onClick={() => {
                    setSelectedTool({ path, id: ws.id });
                    if (collapsed) setCollapsed(false);
                  }}
                  aria-current={selected ? "true" : undefined}
                  title={ws.title}
                  className={`flex w-full flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs transition-colors ${
                    selected
                      ? "bg-accent/8 font-semibold text-accent"
                      : "text-muted hover:bg-raised hover:text-text"
                  }`}
                >
                  <span
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors ${
                      selected ? "bg-accent text-on-accent " : "text-muted"
                    }`}
                  >
                    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d={ws.icon} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span className="truncate leading-tight">{ws.shortLabel}</span>
                </Link>
              );
            })}
          </div>

          <div className="mt-auto flex flex-col items-center gap-2 pb-14 pt-3 lg:pb-14">
            <button
              type="button"
              onClick={toggleThemeValue}
              title={isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
              aria-label={isDark ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối"}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-line text-muted transition-colors hover:bg-raised hover:text-text"
            >
              {isDark ? (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" strokeLinecap="round" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1111.21 3a7 7 0 009.79 9.79z" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            {collapsed && (
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                title="Mở rộng menu công cụ"
                aria-label="Mở rộng menu công cụ"
                className="hidden h-9 w-9 items-center justify-center rounded-lg border border-line text-muted hover:bg-raised hover:text-text lg:flex"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M9 6l6 6-6 6M4 4v16" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            )}
          </div>
        </div>

        {/* Rail 2: Active Tool Sub-menu */}
        {!collapsed && (
          <div className="flex min-w-0 flex-1 flex-col border-r border-line bg-surface lg:w-[228px] lg:flex-none">
            <div className="flex items-center justify-between gap-2 border-b border-line px-3.5 py-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent/8 text-accent">
                  <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                    <path d={activeWorkspace.icon} strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-text">{activeWorkspace.title}</p>
                  <p className="truncate text-xs text-muted">{activeWorkspace.subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                title="Thu gọn menu"
                aria-label="Thu gọn menu"
                className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-text lg:flex"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                  <path d="M15 6l-6 6 6 6M20 4v16" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </button>
            </div>

            <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-3 py-4">
              {activeWorkspace.groups.map((group) => (
                <section key={group.label} aria-label={group.label} className="flex flex-col gap-1">
                  <h2 className="px-2.5 pb-1 text-xs font-semibold text-muted">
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
                        onClick={() => setOpenPath(null)}
                        className={`nav-link flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm transition-colors ${
                          active
                            ? "bg-accent/8 font-semibold text-accent"
                            : "text-text hover:bg-raised hover:text-text"
                        }`}
                      >
                        <svg
                          viewBox="0 0 24 24"
                          width="17"
                          height="17"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.75"
                          aria-hidden="true"
                          className={`shrink-0 ${active ? "text-accent" : "text-muted"}`}
                        >
                          <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  })}
                </section>
              ))}
            </div>
          </div>
        )}
      </nav>
    </>
  );
}

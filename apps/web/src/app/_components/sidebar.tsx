"use client"; // highlights the current section

import Link from "next/link";
import { usePathname } from "next/navigation";

// Each owner adds nothing here: both modules are already listed.
const ITEMS = [
  { href: "/", label: "Trang chính", icon: "M3 11l9-8 9 8v10h-6v-6H9v6H3z" },
  { href: "/data", label: "Dữ liệu", icon: "M4 20V10m6 10V4m6 16v-7m4 7H2" },
  { href: "/research", label: "Nghiên cứu từ khóa", icon: "M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5" },
  { href: "/competitors", label: "Nghiên cứu đối thủ", icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6" },
];

export function Sidebar() {
  const path = usePathname();
  if (path === "/login") return null;
  return (
    <nav aria-label="Điều hướng chính" className="flex shrink-0 flex-col gap-2 border-r p-3 md:w-60 md:p-5">
      <p className="mb-3 hidden text-lg font-semibold md:block">SEO Hupuna</p>
      {ITEMS.map((item) => {
        const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            aria-label={item.label}
            title={item.label}
            className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm ${
              active ? "bg-accent text-on-accent font-semibold" : "text-muted hover:bg-surface"
            }`}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d={item.icon} strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="hidden md:inline">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

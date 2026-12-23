"use client"; // Hupuna AI Studio home hub: introduces available tool suites and quick-launch features.

import Link from "next/link";
import { useMemo, useState } from "react";

type ToolSuite = {
  id: string;
  name: string;
  badge: string;
  description: string;
  href: string;
  primaryLabel: string;
  accent: string;
  icon: string;
  highlights: string[];
  quickLinks: { href: string; label: string }[];
};

type FeatureTool = {
  id: string;
  name: string;
  category: "SEO" | "Hình ảnh" | "Hệ thống";
  description: string;
  href: string;
  icon: string;
  featured?: boolean;
};

const TOOL_SUITES: ToolSuite[] = [
  {
    id: "seo",
    name: "SEO & Nội dung",
    badge: "Đang hoạt động",
    description:
      "Bộ công cụ khép kín cho team Marketing Hupuna: từ nghiên cứu từ khóa, soi cấu trúc đối thủ đến viết bài chuẩn SEO & Rank Math.",
    href: "/seo",
    primaryLabel: "Mở Tổng quan SEO →",
    accent: "bg-blue-50 text-accent",
    icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6",
    highlights: [
      "Quy trình tự động A → Z trên 1 màn hình",
      "Chuẩn thông số sản phẩm & quy tắc Hupuna",
      "Chấm điểm SEO onpage & xuất HTML WordPress",
    ],
    quickLinks: [
      { href: "/pipeline", label: "Quy trình A → Z" },
      { href: "/research", label: "Từ khóa" },
      { href: "/writing/new", label: "Viết bài mới" },
    ],
  },
  {
    id: "images",
    name: "Hình ảnh AI",
    badge: "Đang hoạt động",
    description:
      "Tạo ảnh minh họa bài viết, ảnh sản phẩm bao bì bằng AI và lưu trữ tập trung để tái sử dụng cho nhiều bài viết.",
    href: "/images",
    primaryLabel: "Mở Thư viện ảnh AI →",
    accent: "bg-indigo-50 text-indigo-600",
    icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01",
    highlights: [
      "Gợi ý & tạo ảnh theo ngữ cảnh bài viết SEO",
      "Tự tải ảnh thực tế lên thay thế khi cần",
      "Chỉnh sẵn Alt & chú thích ảnh chuẩn SEO",
    ],
    quickLinks: [
      { href: "/images", label: "Thư viện ảnh" },
    ],
  },
];

const FEATURE_TOOLS: FeatureTool[] = [
  {
    id: "pipeline",
    name: "Quy trình SEO (A → Z)",
    category: "SEO",
    description: "Chạy trọn gói Từ khóa → Đối thủ → Viết bài SEO ngay trên một màn hình.",
    href: "/pipeline",
    icon: "M4 6h5v5H4zM15 6h5v5h-5zM9 8.5h6M15 15h5v5h-5zM17.5 11v4",
    featured: true,
  },
  {
    id: "research",
    name: "Nghiên cứu từ khóa",
    category: "SEO",
    description: "Gợi ý từ khóa Google VN, lọc theo catalog Hupuna và gom cụm chủ đề bài viết.",
    href: "/research",
    icon: "M11 4a7 7 0 100 14 7 7 0 000-14zm5 12l5 5",
  },
  {
    id: "competitors",
    name: "Nghiên cứu đối thủ",
    category: "SEO",
    description: "Quét top SERP, trích xuất từ khóa đối thủ và đề xuất 3 phương án dàn ý.",
    href: "/competitors",
    icon: "M3 17l6-6 4 4 8-9m0 0h-6m6 0v6",
  },
  {
    id: "writing-new",
    name: "Viết bài SEO",
    category: "SEO",
    description: "Tạo dàn ý, viết nháp từng mục, kiểm tra SEO onpage và xuất HTML chuẩn WordPress.",
    href: "/writing/new",
    icon: "M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z",
  },
  {
    id: "writing-batches",
    name: "Viết bài theo lô",
    category: "SEO",
    description: "Tạo hàng loạt bài viết cùng lúc từ danh sách chủ đề đã gom cụm.",
    href: "/writing/batches",
    icon: "M4 6h16M4 12h16M4 18h16",
  },
  {
    id: "images-lib",
    name: "Thư viện ảnh AI",
    category: "Hình ảnh",
    description: "Tạo, duyệt và quản lý hình ảnh minh họa sản phẩm cho nội dung marketing.",
    href: "/images",
    icon: "M4 5h16v14H4zM8 14l2-2 3 3 2-2 3 3M9 9h.01",
  },
  {
    id: "data",
    name: "Website & Dữ liệu",
    category: "Hệ thống",
    description: "Đồng bộ danh mục sản phẩm, bài viết cũ và liên kết nội bộ từ website Hupuna.",
    href: "/data",
    icon: "M4 20V10m6 10V4m6 16v-7m4 7H2",
  },
  {
    id: "ai-settings",
    name: "Quản trị AI",
    category: "Hệ thống",
    description: "Thêm API key và chọn model AI cho từng chức năng.",
    href: "/ai-settings",
    icon: "M15 7a4 4 0 11-3.9 5H8v3H5v3H2v-3l7.2-7.2A4 4 0 0115 7zm0 3h.01",
  },
  {
    id: "rules",
    name: "Quản lý Rule SEO",
    category: "Hệ thống",
    description: "Thiết lập tiêu chuẩn thương hiệu, quy cách sản phẩm và luật kiểm duyệt nội dung.",
    href: "/rules",
    icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 013 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
  },
];

const CATEGORY_FILTERS = ["Tất cả", "SEO", "Hình ảnh", "Hệ thống"] as const;

export function StudioHub() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORY_FILTERS)[number]>("Tất cả");

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return FEATURE_TOOLS.filter((tool) => {
      if (category !== "Tất cả" && tool.category !== category) return false;
      if (!q) return true;
      return (
        tool.name.toLowerCase().includes(q) ||
        tool.description.toLowerCase().includes(q) ||
        tool.category.toLowerCase().includes(q)
      );
    });
  }, [query, category]);

  return (
    <div className="flex flex-col gap-6">
      {/* Hero Banner */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-xs sm:p-6">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-accent">
            Hupuna AI Studio · Nội bộ Marketing
          </span>
          <h2 className="mt-2.5 text-xl font-bold tracking-tight text-text sm:text-2xl">
            Chọn công cụ để bắt đầu công việc hôm nay
          </h2>
          <p className="mt-1.5 text-sm text-muted">
            Tập trung các công cụ AI phục vụ sản xuất nội dung, tối ưu SEO và hình ảnh cho Hupuna trên cùng một nền tảng.
          </p>
        </div>
      </section>

      {/* Main Tool Suites */}
      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-text">Các bộ công cụ hiện có</h2>
          <span className="text-xs text-muted">{TOOL_SUITES.length} không gian làm việc</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {TOOL_SUITES.map((suite) => (
            <article
              key={suite.id}
              className="flex flex-col justify-between gap-4 rounded-2xl border border-line bg-surface p-5 shadow-xs transition-all hover:border-accent/40 hover:shadow-sm"
            >
              <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${suite.accent}`}>
                      <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d={suite.icon} strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <div>
                      <h3 className="text-base font-semibold text-text">{suite.name}</h3>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                        {suite.badge}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="text-sm text-muted">{suite.description}</p>

                <ul className="flex flex-col gap-1.5 text-xs text-slate-700">
                  {suite.highlights.map((item) => (
                    <li key={item} className="flex items-center gap-2">
                      <span className="text-accent" aria-hidden="true">✓</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3.5">
                <div className="flex flex-wrap gap-1.5">
                  {suite.quickLinks.map((ql) => (
                    <Link
                      key={ql.href}
                      href={ql.href}
                      className="rounded-lg border border-line bg-raised/60 px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:border-accent/40 hover:bg-blue-50 hover:text-accent"
                    >
                      {ql.label}
                    </Link>
                  ))}
                </div>
                <Link href={suite.href} className="text-sm font-semibold text-accent hover:underline">
                  {suite.primaryLabel}
                </Link>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Feature Directory */}
      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-text">Danh mục tính năng nhanh</h2>
            <div className="flex flex-wrap gap-1">
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                    category === cat
                      ? "bg-accent text-white"
                      : "border border-line bg-surface text-muted hover:text-text"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <svg
              className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm nhanh công cụ…"
              className="field w-full pl-9 text-sm"
            />
          </div>
        </div>

        {filteredTools.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
            Không tìm thấy công cụ phù hợp với &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredTools.map((tool) => (
              <Link
                key={tool.id}
                href={tool.href}
                className="group flex flex-col justify-between gap-3 rounded-xl border border-line bg-surface p-4 transition-all hover:border-accent/50 hover:shadow-xs"
              >
                <div className="flex flex-col gap-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50 text-accent transition-colors group-hover:bg-accent group-hover:text-white">
                      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                        <path d={tool.icon} strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {tool.featured && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-accent">
                          Nổi bật
                        </span>
                      )}
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-muted">
                        {tool.category}
                      </span>
                    </div>
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-text group-hover:text-accent">{tool.name}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{tool.description}</p>
                  </div>
                </div>
                <span className="text-xs font-medium text-accent opacity-80 group-hover:opacity-100">
                  Mở công cụ →
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

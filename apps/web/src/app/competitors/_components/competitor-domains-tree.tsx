"use client";

import {
  CreateJobResponseSchema,
  type CompetitorDomainStatus,
  type CompetitorPageDto,
  type CompetitorSitemapBucket,
  type CompetitorWorkspace,
  type KeywordCandidateDto,
} from "@seo/shared";
import { useMemo, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";

const BUCKET_LABELS: Record<CompetitorSitemapBucket, string> = {
  blog: "Blog / Bài viết",
  category: "Danh mục",
  product: "Sản phẩm",
  page: "Trang tĩnh",
  other: "Khác",
};

const BUCKET_TONE: Record<CompetitorSitemapBucket, string> = {
  blog: "bg-indigo-50 text-indigo-700 border-indigo-200",
  category: "bg-sky-50 text-sky-700 border-sky-200",
  product: "bg-emerald-50 text-emerald-700 border-emerald-200",
  page: "bg-slate-100 text-slate-700 border-slate-200",
  other: "bg-raised text-muted border-line",
};

const SITEMAP_STATUS_META: Record<
  CompetitorDomainStatus,
  { label: string; cls: string }
> = {
  ok: {
    label: "Sitemap ✓",
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  fallback: {
    label: "Link nội bộ",
    cls: "bg-amber-50 text-amber-800 border-amber-200",
  },
  empty: {
    label: "Sitemap ít trang khớp",
    cls: "bg-slate-100 text-slate-700 border-slate-200",
  },
  blocked: {
    label: "Chặn sitemap",
    cls: "bg-red-50 text-red-700 border-red-200",
  },
  pending: {
    label: "Đang quét...",
    cls: "bg-raised text-muted border-line",
  },
};

function readableSlug(url: string): string {
  try {
    const path = decodeURIComponent(new URL(url).pathname)
      .replace(/^\/+|\/+$/g, "")
      .replace(/\.(?:html?|php|aspx?)$/i, "");
    if (!path) return url;
    const last = path.split("/").pop() ?? path;
    return last.replace(/[-_]+/g, " ");
  } catch {
    return url;
  }
}

function pageBucketOf(p: CompetitorPageDto): CompetitorSitemapBucket {
  if (p.sitemapBucket) return p.sitemapBucket;
  if (p.pageType === "blog") return "blog";
  if (p.pageType === "product") return "product";
  if (p.pageType === "category") return "category";
  return "other";
}

export function CompetitorDomainsTree({
  workspace,
  candidates,
  busy,
  onDomainAdded,
  onFilterCandidatesByDomain,
  onReextract,
  reextracting,
  onError,
  onNotice,
}: {
  workspace: CompetitorWorkspace;
  candidates: KeywordCandidateDto[];
  busy: boolean;
  onDomainAdded: (jobId: string, domain: string) => void;
  onFilterCandidatesByDomain: (domain: string) => void;
  onReextract: () => void;
  reextracting: boolean;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const domains = workspace.domains ?? [];
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (domains[0]) init[domains[0].domain] = true;
    return init;
  });
  const [bucketFilter, setBucketFilter] = useState<
    Record<string, CompetitorSitemapBucket | "all" | "crawled">
  >({});
  const [newDomain, setNewDomain] = useState("");
  const [addingDomain, setAddingDomain] = useState(false);

  const pagesByDomain = useMemo(() => {
    const map = new Map<string, CompetitorPageDto[]>();
    for (const page of workspace.pages) {
      const dom = page.domain.toLowerCase().replace(/^www\./, "");
      const list = map.get(dom) ?? [];
      list.push(page);
      map.set(dom, list);
    }
    for (const [dom, list] of map.entries()) {
      list.sort((a, b) => {
        const aCrawled = a.fetchedAt && !a.crawlError ? 1 : 0;
        const bCrawled = b.fetchedAt && !b.crawlError ? 1 : 0;
        if (bCrawled !== aCrawled) return bCrawled - aCrawled;
        const aPos = a.position ?? 999;
        const bPos = b.position ?? 999;
        if (aPos !== bPos) return aPos - bPos;
        return (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0);
      });
      map.set(dom, list);
    }
    return map;
  }, [workspace.pages]);

  const sectionsByPage = useMemo(() => {
    const map = new Map<number, typeof workspace.sections>();
    for (const s of workspace.sections) {
      const list = map.get(s.pageId) ?? [];
      list.push(s);
      map.set(s.pageId, list);
    }
    return map;
  }, [workspace.sections]);

  const keywordCountByDomain = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of candidates) {
      const doms = new Set(
        c.evidence
          .map((e) => e.domain?.toLowerCase().replace(/^www\./, ""))
          .filter(Boolean) as string[],
      );
      for (const d of doms) {
        map.set(d, (map.get(d) ?? 0) + 1);
      }
    }
    return map;
  }, [candidates]);

  const totals = useMemo(() => {
    const subpages = workspace.pages.filter((p) => p.source !== "serp").length;
    const crawled = workspace.pages.filter(
      (p) => p.fetchedAt && !p.crawlError,
    ).length;
    return { domains: domains.length, subpages, crawled };
  }, [domains.length, workspace.pages]);

  async function submitAddDomain() {
    const raw = newDomain.trim();
    if (!raw) {
      onError("Nhập tên miền đối thủ (ví dụ: cartongiare.com).");
      return;
    }
    setAddingDomain(true);
    try {
      const res = await callBe(
        CreateJobResponseSchema,
        `competitors/runs/${workspace.run.id}/domains`,
        jsonBody("POST", { domain: raw }),
      );
      setNewDomain("");
      onNotice(`Đang đọc sitemap và crawl trang con của ${raw}...`);
      onDomainAdded(res.jobId, raw);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setAddingDomain(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Top summary & Add Domain bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs lg:flex-nowrap">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-text">
            Cây website đối thủ &amp; trang con từ Sitemap
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            <strong>{totals.domains}</strong> website đối thủ ·{" "}
            <strong>{totals.subpages}</strong> trang con lọc từ sitemap/link nội
            bộ · <strong>{totals.crawled}</strong> trang đã crawl sâu lấy
            Title/H1/H2/H3
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              aria-label="Thêm domain đối thủ"
              value={newDomain}
              onChange={(e) => setNewDomain(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") void submitAddDomain();
              }}
              placeholder="+ Thêm domain (vd: cartongiare.com)"
              className="h-9 w-52 rounded-md border border-line bg-surface px-2.5 text-xs text-text focus:border-accent"
            />
            <button
              type="button"
              disabled={addingDomain || busy || !newDomain.trim()}
              onClick={() => void submitAddDomain()}
              className="inline-flex h-9 items-center whitespace-nowrap rounded-md bg-accent px-3 text-xs font-medium text-white hover:bg-accent/90 disabled:opacity-50"
            >
              {addingDomain ? "Đang gửi..." : "Quét sitemap"}
            </button>
          </div>
          <button
            type="button"
            disabled={reextracting || busy}
            onClick={onReextract}
            className="inline-flex h-9 items-center whitespace-nowrap rounded-md border border-line bg-surface px-3 text-xs font-medium text-text hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {reextracting ? "Đang trích xuất..." : "Trích xuất lại từ khóa"}
          </button>
        </div>
      </div>

      {/* Domain accordion cards */}
      <div className="flex flex-col gap-3">
        {domains.map((dom) => {
          const domKey = dom.domain.toLowerCase().replace(/^www\./, "");
          const pages = pagesByDomain.get(domKey) ?? [];
          const isOpen = Boolean(expanded[dom.domain]);
          const statusMeta = SITEMAP_STATUS_META[dom.sitemapStatus];
          const kwCount = keywordCountByDomain.get(domKey) ?? 0;
          const activeFilter = bucketFilter[dom.domain] ?? "all";

          const blogCount = pages.filter((p) => pageBucketOf(p) === "blog").length;
          const productCount = pages.filter(
            (p) => pageBucketOf(p) === "product",
          ).length;
          const categoryCount = pages.filter(
            (p) => pageBucketOf(p) === "category",
          ).length;
          const crawledCount = pages.filter(
            (p) => p.fetchedAt && !p.crawlError,
          ).length;

          const visiblePages = pages.filter((p) => {
            if (activeFilter === "all") return true;
            if (activeFilter === "crawled")
              return Boolean(p.fetchedAt && !p.crawlError);
            return pageBucketOf(p) === activeFilter;
          });

          return (
            <section
              key={dom.id}
              className="overflow-hidden rounded-xl border border-line bg-surface shadow-xs"
            >
              {/* Domain Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => ({
                      ...prev,
                      [dom.domain]: !prev[dom.domain],
                    }))
                  }
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <span
                    className={`mt-0.5 inline-block text-xs text-muted transition-transform ${
                      isOpen ? "rotate-90" : ""
                    }`}
                  >
                    ▶
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {dom.serpPosition !== null ? (
                        <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent">
                          Top #{dom.serpPosition}
                        </span>
                      ) : (
                        <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-medium text-muted">
                          Domain trực tiếp
                        </span>
                      )}
                      <span className="text-sm font-bold text-text">
                        {dom.domain}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${statusMeta.cls}`}
                      >
                        {statusMeta.label}
                      </span>
                      {dom.sitemapUrl && (
                        <a
                          href={dom.sitemapUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs text-accent hover:underline"
                        >
                          sitemap.xml ↗
                        </a>
                      )}
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span>
                        <strong className="text-text">{pages.length}</strong>{" "}
                        trang liên quan
                        {dom.totalSitemapUrls > 0
                          ? ` / ${dom.totalSitemapUrls.toLocaleString("vi-VN")} URL sitemap`
                          : ""}
                      </span>
                      {blogCount > 0 && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs text-indigo-700">
                          {blogCount} Blog
                        </span>
                      )}
                      {categoryCount > 0 && (
                        <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs text-sky-700">
                          {categoryCount} Danh mục
                        </span>
                      )}
                      {productCount > 0 && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs text-emerald-700">
                          {productCount} Sản phẩm
                        </span>
                      )}
                      <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-text">
                        {crawledCount} đã crawl sâu
                      </span>
                      <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                        {kwCount} từ khóa đề xuất
                      </span>
                    </div>
                    {dom.note && (
                      <p className="mt-1 text-xs text-muted">{dom.note}</p>
                    )}
                  </div>
                </button>

                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onFilterCandidatesByDomain(domKey)}
                    className="rounded-lg border border-accent/30 bg-accent/5 px-3 py-1.5 text-xs font-medium text-accent hover:bg-accent/10"
                  >
                    Xem {kwCount} từ khóa →
                  </button>
                </div>
              </div>

              {/* Expanded Sub-pages List */}
              {isOpen && (
                <div className="border-t border-line bg-raised/30 px-4 py-3">
                  {/* Sub-page filters */}
                  <div className="mb-2.5 flex flex-wrap items-center gap-1.5 text-xs">
                    {(
                      [
                        ["all", `Tất cả (${pages.length})`],
                        ["crawled", `Đã crawl sâu (${crawledCount})`],
                        ...(blogCount > 0
                          ? ([["blog", `Blog (${blogCount})`]] as const)
                          : []),
                        ...(categoryCount > 0
                          ? ([["category", `Danh mục (${categoryCount})`]] as const)
                          : []),
                        ...(productCount > 0
                          ? ([["product", `Sản phẩm (${productCount})`]] as const)
                          : []),
                      ] as readonly (readonly [
                        CompetitorSitemapBucket | "all" | "crawled",
                        string,
                      ])[]
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() =>
                          setBucketFilter((prev) => ({
                            ...prev,
                            [dom.domain]: key,
                          }))
                        }
                        className={`rounded-md px-2.5 py-1 font-medium transition ${
                          activeFilter === key
                            ? "bg-[#0f1b3d] text-white"
                            : "border border-line bg-surface text-muted hover:text-text"
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  {visiblePages.length === 0 ? (
                    <p className="py-4 text-center text-xs text-muted">
                      Không có trang con nào khớp bộ lọc này.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
                      <table className="w-full min-w-[700px] border-collapse text-left text-xs">
                        <thead className="bg-raised text-xs text-muted">
                          <tr>
                            <th className="px-3 py-2 font-medium">
                              Trang con (Tiêu đề / Slug)
                            </th>
                            <th className="px-3 py-2 font-medium">
                              Loại &amp; Nguồn
                            </th>
                            <th className="px-3 py-2 font-medium">Cập nhật</th>
                            <th className="px-3 py-2 font-medium">
                              Trạng thái crawl
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                          {visiblePages.map((p) => {
                            const bkt = pageBucketOf(p);
                            const headings = sectionsByPage.get(p.id) ?? [];
                            const crawledOk = Boolean(
                              p.fetchedAt && !p.crawlError,
                            );
                            const srcLabel =
                              p.source === "sitemap"
                                ? "Sitemap"
                                : p.source === "internal_link"
                                  ? "Link nội bộ"
                                  : `SERP #${p.position ?? "?"}`;

                            return (
                              <tr key={p.id} className="align-top">
                                <td className="px-3 py-2.5">
                                  <div className="font-medium text-text">
                                    {p.title || readableSlug(p.url)}
                                  </div>
                                  <a
                                    href={p.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="mt-0.5 block max-w-md truncate text-xs text-accent hover:underline"
                                  >
                                    {p.url}
                                  </a>
                                  {headings.length > 0 && (
                                    <details className="mt-1">
                                      <summary className="cursor-pointer text-xs text-muted hover:text-accent">
                                        Xem {headings.length} heading (H1–H3)
                                      </summary>
                                      <ul className="mt-1 space-y-0.5 pl-3 text-xs text-muted">
                                        {headings.slice(0, 12).map((h) => (
                                          <li key={h.id}>
                                            <span className="font-semibold uppercase text-text">
                                              {h.tag}:
                                            </span>{" "}
                                            {h.text}
                                          </li>
                                        ))}
                                      </ul>
                                    </details>
                                  )}
                                </td>
                                <td className="px-3 py-2.5">
                                  <div className="flex flex-wrap gap-1">
                                    <span
                                      className={`rounded border px-1.5 py-0.5 text-xs ${BUCKET_TONE[bkt]}`}
                                    >
                                      {BUCKET_LABELS[bkt]}
                                    </span>
                                    <span className="rounded bg-raised px-1.5 py-0.5 text-xs text-muted">
                                      {srcLabel}
                                    </span>
                                  </div>
                                </td>
                                <td className="whitespace-nowrap px-3 py-2.5 text-muted">
                                  {p.lastmod
                                    ? new Date(p.lastmod).toLocaleDateString(
                                        "vi-VN",
                                      )
                                    : "—"}
                                </td>
                                <td className="px-3 py-2.5">
                                  {crawledOk ? (
                                    <span className="text-emerald-700">
                                      Đã crawl ·{" "}
                                      {(p.wordCount ?? 0).toLocaleString(
                                        "vi-VN",
                                      )}{" "}
                                      từ · {headings.length} heading
                                    </span>
                                  ) : p.crawlError ? (
                                    <span className="text-red-600">
                                      Lỗi: {p.crawlError}
                                    </span>
                                  ) : (
                                    <span className="text-muted">
                                      Từ sitemap (chỉ mục)
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

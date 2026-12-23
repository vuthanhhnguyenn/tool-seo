"use client"; // Keyword Explorer hero form, real-data summary KPIs, and filterable run history

import { CreateRunResultSchema, isWholeCatalog, ProductGroupSchema, RunSchema, type CreateRun } from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, Pagination, primary, Problem } from "../../_components/ui";
import { readCreateRun } from "../_utils/create-run";
import { ModelPicker } from "../../writing/_components/model-picker";
import { StatusBadge } from "../../_components/status";
import { statusInfo } from "../../_utils/status.util";
import { BUSY } from "./labels";

const Groups = ProductGroupSchema.array();
const groupLabel = (name?: string) => (name && isWholeCatalog(name) ? "Toàn bộ catalog" : name ?? "—");
const RunList = z.object({
  items: RunSchema.array(),
  total: z.number().int().nonnegative(),
  limit: z.number().int().positive(),
  offset: z.number().int().nonnegative(),
});
const MAX_SEEDS = 5;
const QUICK_SAMPLES = ["hộp carton", "màng pe quấn hàng", "băng dính đóng hàng"];

type StatusFilter = "all" | "done" | "busy" | "awaiting_budget" | "failed";

export function Runs() {
  const groups = useLoad(Groups, "catalog/groups");
  const router = useRouter();

  const [seedList, setSeedList] = useState<string[]>([]);
  const [draftSeed, setDraftSeed] = useState("");
  const [bulkMode, setBulkMode] = useState(false);
  const [bulkText, setBulkText] = useState("");
  const [groupId, setGroupId] = useState<number | null>(null);
  const currentGroup = groupId ?? groups.data?.find((g) => isWholeCatalog(g.name))?.id ?? groups.data?.[0]?.id ?? null;
  const [auto, setAuto] = useState(false);
  const [newProduct, setNewProduct] = useState(false);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  // A finished run with the same seeds and group exists: the user decides, nothing is skipped silently.
  const [similar, setSimilar] = useState<{ id: number; at: string; body: CreateRun } | null>(null);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const query = debouncedSearchQuery;
  const matchingGroupIds = query
    ? (groups.data ?? []).filter((group) => groupLabel(group.name).toLowerCase().includes(query.toLowerCase())).map((group) => group.id)
    : [];
  const params = new URLSearchParams({ limit: String(pageSize), offset: String(offset), status: statusFilter });
  if (query) params.set("q", query);
  if (matchingGroupIds.length) params.set("groupIds", matchingGroupIds.join(","));
  const runs = useLoad(RunList, `research/runs?${params.toString()}`);

  function addSeeds(items: string[]) {
    setSeedList((prev) => {
      const next = [...prev];
      const existing = new Set(prev.map((s) => s.toLowerCase()));
      for (const raw of items) {
        const val = raw.trim();
        if (!val || next.length >= MAX_SEEDS) continue;
        const lower = val.toLowerCase();
        if (existing.has(lower)) continue;
        existing.add(lower);
        next.push(val);
      }
      return next;
    });
  }

  function removeSeed(index: number) {
    setSeedList((prev) => prev.filter((_, i) => i !== index));
  }

  function toggleBulkMode() {
    if (bulkMode) {
      const lines = bulkText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, MAX_SEEDS);
      setSeedList(lines);
      setDraftSeed("");
      setBulkMode(false);
    } else {
      const merged = [...seedList, ...(draftSeed.trim() ? [draftSeed.trim()] : [])].slice(0, MAX_SEEDS);
      setBulkText(merged.join("\n"));
      setBulkMode(true);
    }
  }

  async function start(event: React.FormEvent) {
    event.preventDefault();
    if (currentGroup === null) {
      setState({ error: "Chưa có nhóm sản phẩm. Hãy đồng bộ website ở màn Dữ liệu trước." });
      return;
    }

    const combinedSeeds = bulkMode
      ? bulkText
      : [...seedList, ...(draftSeed.trim() ? [draftSeed.trim()] : [])].join("\n");

    const parsed = readCreateRun({ seeds: combinedSeeds, groupId: currentGroup, auto, newProduct });
    if (!parsed.success) return setState({ error: "Nhập từ 1 đến 5 từ khóa gốc (nhấn Enter hoặc mỗi dòng một từ)" });
    await submit(parsed.data);
  }

  async function submit(body: CreateRun) {
    setState({ busy: true });
    setSimilar(null);
    try {
      const result = await callBe(CreateRunResultSchema, "research/runs", jsonBody("POST", body));
      if ("similarRunId" in result) {
        setSimilar({ id: result.similarRunId, at: result.similarCreatedAt, body });
        setState({});
        return;
      }
      router.push(`/research/${result.runId}`);
    } catch (cause) {
      setState({ error: errorMessage(cause) });
    }
  }

  const groupMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const g of groups.data ?? []) {
      map.set(g.id, groupLabel(g.name));
    }
    return map;
  }, [groups.data]);

  const filteredRuns = runs.data?.items ?? [];
  const recentRuns = useMemo(() => offset === 0 ? (runs.data?.items ?? []).slice(0, 6) : [], [offset, runs.data]);
  const filterTabs: [StatusFilter, string][] = [
    ["all", "Tất cả"],
    ["done", "Xong"],
    ["busy", "Đang chạy"],
    ["awaiting_budget", "Chờ gom cụm"],
    ["failed", "Lỗi"],
  ];
  const activeSeedCount = bulkMode
    ? bulkText.split(/\r?\n/).filter((l) => l.trim()).length
    : seedList.length + (draftSeed.trim() ? 1 : 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Main Hero Keyword Explorer Card */}
      <section className="rounded-2xl border border-line bg-surface p-4 shadow-xs sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-text">Khám phá từ khóa mới</h2>
            <span className="rounded-full border border-line bg-raised px-2.5 py-0.5 text-xs text-muted">
              Google VN · Gợi ý miễn phí
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <ModelPicker flow="research" compact disabled={state.busy} />
            <span className="font-mono tabular-nums text-muted">
              {Math.min(activeSeedCount, MAX_SEEDS)} / {MAX_SEEDS} từ
            </span>
            <button
              type="button"
              onClick={toggleBulkMode}
              className="font-medium text-accent hover:underline"
            >
              {bulkMode ? "Quay lại thanh tìm" : "Nhập nhiều dòng"}
            </button>
          </div>
        </div>

        {groups.error && <Problem message={groups.error} retry={groups.reload} />}
        {groups.data?.length === 0 && (
          <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Chưa có nhóm sản phẩm để nghiên cứu. Vào trang{" "}
            <Link href="/data" className="font-medium underline">
              Website
            </Link>{" "}
            để đồng bộ dữ liệu rồi thử lại.
          </p>
        )}

        <form onSubmit={start} className="flex flex-col gap-3.5 text-sm">
          {!bulkMode ? (
            <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-[minmax(0,1fr)_230px_auto]">
              {/* Chip Input */}
              <div className="flex min-h-[46px] flex-wrap items-center gap-1.5 rounded-xl border border-line bg-raised/40 px-3 py-1.5 transition focus-within:border-accent focus-within:bg-surface focus-within:ring-2 focus-within:ring-accent/15">
                <svg
                  className="h-4 w-4 shrink-0 text-muted"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                {seedList.map((seed, idx) => (
                  <span
                    key={`${seed}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f1b3d] px-2.5 py-1 text-xs font-medium text-white"
                  >
                    <span>{seed}</span>
                    <button
                      type="button"
                      aria-label={`Xóa ${seed}`}
                      onClick={() => removeSeed(idx)}
                      className="opacity-75 hover:opacity-100"
                    >
                      ×
                    </button>
                  </span>
                ))}
                <input
                  type="text"
                  value={draftSeed}
                  disabled={seedList.length >= MAX_SEEDS}
                  placeholder={
                    seedList.length >= MAX_SEEDS
                      ? "Đã đủ tối đa 5 từ khóa gốc"
                      : seedList.length === 0
                        ? "Nhập từ khóa gốc (ví dụ: hộp carton) rồi nhấn Enter..."
                        : "Thêm từ khóa rồi nhấn Enter..."
                  }
                  className="min-w-[160px] flex-1 bg-transparent py-1 text-sm text-text outline-none placeholder:text-muted"
                  onChange={(e) => setDraftSeed(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === ",") {
                      if (draftSeed.trim()) {
                        e.preventDefault();
                        addSeeds([draftSeed]);
                        setDraftSeed("");
                      } else if (e.key === ",") {
                        e.preventDefault();
                      }
                    } else if (e.key === "Backspace" && !draftSeed && seedList.length > 0) {
                      removeSeed(seedList.length - 1);
                    }
                  }}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData("text");
                    if (pasted.includes("\n")) {
                      e.preventDefault();
                      addSeeds(pasted.split(/\r?\n/));
                    }
                  }}
                />
              </div>

              {/* Group Dropdown */}
              <select
                aria-label="Nhóm sản phẩm"
                className="h-[46px] w-full rounded-xl border border-line bg-surface px-3 text-sm text-text outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/15"
                value={currentGroup ?? ""}
                onChange={(e) => setGroupId(Number(e.target.value))}
              >
                {!groups.data && <option value="">{groups.error ? "Không tải được nhóm" : "Đang tải nhóm…"}</option>}
                {groups.data?.map((g) => (
                  <option key={g.id} value={g.id}>
                    {isWholeCatalog(g.name) ? `Toàn bộ catalog (${g.count})` : `${g.name} (${g.count})`}
                  </option>
                ))}
              </select>

              {/* Primary CTA */}
              <button
                type="submit"
                disabled={state.busy || !groups.data?.length}
                className="inline-flex h-[46px] items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
              >
                {state.busy ? (
                  <span className="spinner" aria-hidden="true" />
                ) : (
                  <svg
                    className="h-4 w-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                )}
                <span>{state.busy ? "Đang bắt đầu..." : "Nghiên cứu"}</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              <textarea
                rows={3}
                className="w-full rounded-xl border border-line bg-surface p-3 text-sm text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent/15"
                placeholder={"Mỗi dòng một từ khóa gốc (tối đa 5)\nhộp carton\nthùng carton chuyển nhà"}
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
              />
              <div className="flex flex-wrap items-center gap-2.5">
                <select
                  aria-label="Nhóm sản phẩm"
                  className="h-[42px] min-w-[220px] rounded-xl border border-line bg-surface px-3 text-sm text-text outline-none focus:border-accent"
                  value={currentGroup ?? ""}
                  onChange={(e) => setGroupId(Number(e.target.value))}
                >
                  {!groups.data && <option value="">{groups.error ? "Không tải được nhóm" : "Đang tải nhóm…"}</option>}
                  {groups.data?.map((g) => (
                    <option key={g.id} value={g.id}>
                      {isWholeCatalog(g.name) ? `Toàn bộ catalog (${g.count})` : `${g.name} (${g.count})`}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={state.busy || !groups.data?.length}
                  className="inline-flex h-[42px] items-center justify-center gap-2 rounded-xl bg-accent px-5 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-50"
                >
                  {state.busy && <span className="spinner" aria-hidden="true" />}
                  <span>{state.busy ? "Đang bắt đầu..." : "Nghiên cứu"}</span>
                </button>
              </div>
            </div>
          )}

          {/* Options + Quick Samples Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-raised/50 px-3 py-1.5 text-xs transition hover:border-accent/60">
                <input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} />
                <span className="font-medium text-text">AI tự quyết cả từ chưa chắc</span>
                <span className="hidden text-muted sm:inline">· giảm bước duyệt tay</span>
              </label>
              <label
                className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-raised/50 px-3 py-1.5 text-xs transition hover:border-accent/60"
                title="Giữ cả từ về sản phẩm công ty chưa bán, để xem có nên làm hàng mới. Không tự thêm thông số."
              >
                <input type="checkbox" checked={newProduct} onChange={(e) => setNewProduct(e.target.checked)} />
                <span className="font-medium text-text">Phát triển sản phẩm mới</span>
                <span className="hidden text-muted sm:inline">· giữ cả SP chưa bán</span>
              </label>
            </div>

            {!bulkMode && seedList.length < MAX_SEEDS && (
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted">Gợi ý nhanh:</span>
                {QUICK_SAMPLES.map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => addSeeds([sample])}
                    className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-muted transition hover:border-accent hover:text-text"
                  >
                    + {sample}
                  </button>
                ))}
              </div>
            )}
          </div>

          {similar && (
            <div role="alert" className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-3">
              <p>
                Đã có lượt nghiên cứu tương tự (chạy ngày {new Date(similar.at).toLocaleDateString("vi-VN")}).
                Mở lượt cũ hay chạy lại? Chạy lại tốn thêm lượt gọi AI.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={primary} onClick={() => router.push(`/research/${similar.id}`)}>
                  Mở lượt cũ
                </button>
                <button type="button" className={button} onClick={() => submit({ ...similar.body, force: true })}>
                  Chạy lại
                </button>
              </div>
            </div>
          )}
          {state.error && <Problem message={state.error} />}
        </form>

        {/* Recent Searches Strip (AIKTP style) */}
        {recentRuns.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-line pt-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-muted">
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <polyline points="12 6 12 12 16 14" />
              </svg>
              Tìm gần đây:
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {recentRuns.map((r, idx) => (
                <Link
                  key={r.id}
                  href={`/research/${r.id}`}
                  className={`rounded-full px-3 py-1 font-medium transition ${
                    idx === 0
                      ? "bg-[#0f1b3d] text-white hover:opacity-90"
                      : "border border-line bg-raised text-text hover:border-accent"
                  }`}
                >
                  #{r.id} {r.seeds[0] ?? "Lượt nghiên cứu"}
                  {r.seeds.length > 1 ? ` +${r.seeds.length - 1}` : ""}
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Run History Card with Status Filter & Search */}
      <section className="overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold text-text">Các lượt đã chạy</h2>
            <div className="flex flex-wrap items-center gap-1 text-xs">
              {filterTabs.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setStatusFilter(key);
                      setOffset(0);
                    }}
                    className={`rounded-lg px-2.5 py-1 font-medium transition ${
                      statusFilter === key
                        ? "bg-accent text-white"
                        : "border border-line bg-raised text-muted hover:text-text"
                    }`}
                  >
                    {label}
                  </button>
              ))}
            </div>
          </div>

          <input
            type="search"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setOffset(0);
            }}
            placeholder="Tìm từ khóa gốc, nhóm hoặc #ID"
            className="w-full rounded-lg border border-line bg-raised/40 px-3 py-1.5 text-xs text-text outline-none transition focus:border-accent focus:bg-surface sm:w-64"
          />
        </div>

        <div className="p-0">
          {runs.error && (
            <div className="p-4">
              <Problem message={runs.error} retry={runs.reload} />
            </div>
          )}
          {!runs.data && !runs.error && (
            <div role="status" aria-label="Đang tải" className="flex flex-col gap-2 p-5">
              <div className="skeleton h-4 w-48" />
              <div className="skeleton h-4 w-72" />
              <div className="skeleton h-4 w-60" />
            </div>
          )}
          {runs.data?.total === 0 && (
            <p className="p-6 text-center text-sm text-muted">
              {query || statusFilter !== "all"
                ? "Không tìm thấy lượt nghiên cứu phù hợp với bộ lọc."
                : "Chưa có lượt nghiên cứu nào. Hãy nhập từ khóa gốc ở phía trên để bắt đầu."}
            </p>
          )}
          {runs.data && runs.data.total > 0 && (
            <div className="overflow-x-auto">
              <table className="table w-full min-w-[700px]">
                <thead>
                  <tr>
                    <th className="pl-5">Lượt &amp; Từ khóa gốc</th>
                    <th>Nhóm sản phẩm</th>
                    <th>Cấu hình</th>
                    <th>Ngày tạo</th>
                    <th>Trạng thái</th>
                    <th className="pr-5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRuns.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-sm text-muted">
                        Không tìm thấy lượt nghiên cứu nào khớp bộ lọc.
                      </td>
                    </tr>
                  ) : (
                    filteredRuns.map((r) => {
                      const isBusy = BUSY.includes(r.status);
                      return (
                        <tr
                          key={r.id}
                          className="row-link"
                          onClick={() => router.push(`/research/${r.id}`)}
                        >
                          <td className="pl-5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-mono text-xs text-muted">#{r.id}</span>
                              {r.seeds.map((seed, i) => (
                                <Link
                                  key={`${r.id}-${i}`}
                                  href={`/research/${r.id}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="rounded-md border border-line bg-raised/70 px-2 py-0.5 text-xs font-medium text-text hover:border-accent"
                                >
                                  {seed}
                                </Link>
                              ))}
                            </div>
                          </td>
                          <td className="text-xs text-muted">{groupMap.get(r.groupId) ?? "—"}</td>
                          <td>
                            <div className="flex flex-wrap gap-1 text-xs">
                              {r.auto && (
                                <span className="rounded-full bg-raised px-2 py-0.5 text-text">AI tự quyết</span>
                              )}
                              {r.newProduct && (
                                <span className="rounded-full border border-line px-2 py-0.5 text-muted">SP mới</span>
                              )}
                              {!r.auto && !r.newProduct && <span className="text-muted">Tiêu chuẩn</span>}
                            </div>
                          </td>
                          <td className="text-xs tabular-nums text-muted">
                            {new Date(r.createdAt).toLocaleDateString("vi-VN")}
                          </td>
                          <td>
                            <div className="flex flex-col gap-1">
                              <StatusBadge {...statusInfo("run", r.status)} />
                              {isBusy && r.progress > 0 && <span className="text-xs text-muted">{r.progress}%</span>}
                              {isBusy && (
                                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-raised">
                                  <div
                                    className="h-full bg-accent transition-all"
                                    style={{ width: `${Math.max(8, Math.min(100, r.progress))}%` }}
                                  />
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="pr-5 text-right text-xs">
                            <Link
                              href={`/research/${r.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="font-medium text-accent hover:underline"
                            >
                              Mở chi tiết →
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
        {runs.data && runs.data.total > 0 && (
          <div className="px-4 pb-4 sm:px-5">
            <Pagination
              total={runs.data.total}
              page={Math.floor(offset / pageSize)}
              pageSize={pageSize}
              onPageChange={(page) => setOffset(page * pageSize)}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setOffset(0);
              }}
            />
          </div>
        )}
      </section>
    </div>
  );
}

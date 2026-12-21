"use client";

import {
  CreateRunResultSchema,
  ProductGroupSchema,
  RunSchema,
  SeoPipelineSchema,
  type SeoPipeline,
} from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, field, Pagination, primary, Problem, Spinner } from "../../_components/ui";

const PipelinePageSchema = z.object({
  items: SeoPipelineSchema.array(),
  total: z.number(),
  limit: z.number(),
  offset: z.number(),
});
const RunsPageSchema = z.object({
  items: RunSchema.array(),
  total: z.number(),
});
const GroupsSchema = ProductGroupSchema.array();

const RUN_STAGE_LABEL: Record<string, string> = {
  collecting: "Đang thu thập từ khóa",
  filtering: "Đang lọc từ khóa",
  awaiting_budget: "Chờ xác nhận",
  searching: "Đang tìm volume",
  clustering: "Đang phân cụm",
  done: "Hoàn thành",
  failed: "Lỗi",
};

function parseSeeds(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[\r\n,]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 5) break;
  }
  return out;
}

export function PipelineList() {
  const router = useRouter();
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [searchText, setSearchText] = useState("");
  const query = new URLSearchParams({
    limit: String(pageSize),
    offset: String(page * pageSize),
  });
  if (searchText.trim()) query.set("q", searchText.trim());
  const pipelines = useLoad(PipelinePageSchema, `pipelines?${query.toString()}`);
  const runs = useLoad(RunsPageSchema, "research/runs?limit=50&offset=0");
  const groups = useLoad(GroupsSchema, "catalog/groups");

  const availableRuns = (runs.data?.items ?? []).filter((r) => r.status !== "failed");
  const defaultGroupId =
    groups.data?.find((g) => /tất cả|tat ca/i.test(g.name))?.id ?? groups.data?.[0]?.id ?? null;

  const [mode, setMode] = useState<"new" | "existing">("new");
  const [seedInput, setSeedInput] = useState("");
  const [groupIdOverride, setGroupIdOverride] = useState<number | null>(null);
  const [selectedRunId, setSelectedRunId] = useState("");
  const [name, setName] = useState("");
  const [similar, setSimilar] = useState<{
    runId: number;
    createdAt: string;
    seeds: string[];
    groupId: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const currentGroupId = groupIdOverride ?? defaultGroupId;

  function onSelectRun(rawId: string) {
    setSelectedRunId(rawId);
    const run = availableRuns.find((r) => String(r.id) === rawId);
    if (run && !name.trim()) {
      setName(`Quy trình: ${run.seeds.slice(0, 2).join(", ")}`);
    }
  }

  async function createPipelineAndOpen(runId: number, fallbackLabel: string) {
    const cleanName = name.trim() || fallbackLabel;
    const created = await callBe(
      SeoPipelineSchema,
      "pipelines",
      jsonBody("POST", { name: cleanName, researchRunId: runId }),
    );
    router.push(`/pipeline/${encodeURIComponent(created.id)}`);
  }

  async function startNewResearch(seeds: string[], groupId: number, force = false) {
    setBusy(true);
    setError(null);
    setSimilar(null);
    try {
      const result = await callBe(
        CreateRunResultSchema,
        "research/runs",
        jsonBody("POST", { seeds, groupId, auto: true, force }),
      );
      if ("similarRunId" in result) {
        setSimilar({
          runId: result.similarRunId,
          createdAt: result.similarCreatedAt,
          seeds,
          groupId,
        });
        return;
      }
      await createPipelineAndOpen(result.runId, `Quy trình: ${seeds.slice(0, 2).join(", ")}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "new") {
      const seeds = parseSeeds(seedInput);
      if (seeds.length === 0) {
        setError("Hãy nhập ít nhất 1 từ khóa gốc (tối đa 5 từ, cách nhau bằng dấu phẩy hoặc xuống dòng).");
        return;
      }
      if (currentGroupId === null) {
        setError("Chưa có nhóm sản phẩm Hupuna. Hãy đồng bộ website ở mục Website trước.");
        return;
      }
      await startNewResearch(seeds, currentGroupId, false);
      return;
    }

    const runId = Number(selectedRunId);
    if (!Number.isInteger(runId) || runId <= 0) {
      setError("Hãy chọn một lượt Nghiên cứu từ khóa.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createPipelineAndOpen(runId, `Quy trình từ khóa #${runId}`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  async function onDelete(item: SeoPipeline) {
    if (!window.confirm(`Xóa quy trình "${item.name}"? (Dữ liệu nghiên cứu và bài viết cũ vẫn được giữ nguyên)`)) {
      return;
    }
    setDeletingId(item.id);
    setError(null);
    try {
      await callBe(anything, `pipelines/${encodeURIComponent(item.id)}`, { method: "DELETE" });
      pipelines.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card title="Bắt đầu quy trình mới">
        <div className="mb-4 flex flex-wrap gap-2">
          <button
            type="button"
            className={mode === "new" ? primary : button}
            disabled={busy}
            onClick={() => {
              setMode("new");
              setError(null);
              setSimilar(null);
            }}
          >
            Nhập từ khóa mới (tự nghiên cứu)
          </button>
          <button
            type="button"
            className={mode === "existing" ? primary : button}
            disabled={busy}
            onClick={() => {
              setMode("existing");
              setError(null);
              setSimilar(null);
            }}
          >
            Chọn lượt từ khóa đã có ({availableRuns.length})
          </button>
        </div>

        <form onSubmit={onSubmit} className="grid gap-4">
          {mode === "new" ? (
            <div className="grid gap-4 md:grid-cols-[1.4fr_1fr_1fr_auto] md:items-end">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">1. Từ khóa gốc (tối đa 5, cách nhau dấu phẩy)</span>
                <input
                  type="text"
                  className={field}
                  value={seedInput}
                  disabled={busy}
                  placeholder="Ví dụ: hộp carton đóng hàng, thùng carton 3 lớp"
                  onChange={(e) => {
                    setSeedInput(e.target.value);
                    setSimilar(null);
                  }}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">2. Nhóm sản phẩm Hupuna</span>
                <select
                  className={field}
                  value={currentGroupId ?? ""}
                  disabled={busy || (!groups.data && !groups.error)}
                  onChange={(e) => setGroupIdOverride(Number(e.target.value))}
                >
                  {(groups.data ?? []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">3. Tên quy trình (tùy chọn)</span>
                <input
                  type="text"
                  className={field}
                  value={name}
                  disabled={busy}
                  placeholder="Tự đặt theo từ khóa"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button type="submit" className={primary} disabled={busy || !seedInput.trim()}>
                {busy ? "Đang khởi chạy…" : "Nghiên cứu & Bắt đầu →"}
              </button>
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">1. Chọn lượt Nghiên cứu từ khóa</span>
                <select
                  className={field}
                  value={selectedRunId}
                  disabled={busy || (!runs.data && !runs.error)}
                  onChange={(e) => onSelectRun(e.target.value)}
                >
                  <option value="">— Chọn lượt nghiên cứu —</option>
                  {availableRuns.map((run) => (
                    <option key={run.id} value={run.id}>
                      #{run.id} · {run.seeds.join(", ")} ({RUN_STAGE_LABEL[run.status] ?? run.status})
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">2. Tên quy trình</span>
                <input
                  type="text"
                  className={field}
                  value={name}
                  disabled={busy}
                  placeholder="Ví dụ: Chiến dịch hộp carton tháng 12"
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <button type="submit" className={primary} disabled={busy || !selectedRunId}>
                {busy ? "Đang tạo…" : "Bắt đầu quy trình →"}
              </button>
            </div>
          )}
        </form>

        {similar && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm text-blue-900">
            <span>
              Từ khóa này đã có lượt nghiên cứu <strong>#{similar.runId}</strong> (lúc{" "}
              {new Date(similar.createdAt).toLocaleString("vi-VN")}). Bạn muốn dùng lại cho nhanh hay chạy mới?
            </span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={primary}
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setError(null);
                  try {
                    await createPipelineAndOpen(
                      similar.runId,
                      `Quy trình: ${similar.seeds.slice(0, 2).join(", ")}`,
                    );
                  } catch (cause) {
                    setError(errorMessage(cause));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Dùng lại lượt #{similar.runId} →
              </button>
              <button
                type="button"
                className={button}
                disabled={busy}
                onClick={() => void startNewResearch(similar.seeds, similar.groupId, true)}
              >
                Vẫn chạy nghiên cứu mới
              </button>
            </div>
          </div>
        )}

        {error && (
          <div className="mt-3">
            <Problem message={error} />
          </div>
        )}
      </Card>

      <Card title="Các quy trình đang triển khai">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            className={`${field} max-w-sm`}
            placeholder="Tìm theo tên quy trình…"
            value={searchText}
            onChange={(e) => {
              setSearchText(e.target.value);
              setPage(0);
            }}
          />
        </div>
        {!pipelines.data && !pipelines.error && <Spinner />}
        {pipelines.error && <Problem message={pipelines.error} retry={pipelines.reload} />}
        {pipelines.data && pipelines.data.items.length === 0 && (
          <p className="text-sm text-muted">
            {searchText.trim()
              ? "Không tìm thấy quy trình nào khớp từ khóa."
              : "Chưa có quy trình nào. Nhập từ khóa mới ở trên để chạy tự động từ Bước 1 → Bước 3."}
          </p>
        )}
        {pipelines.data && pipelines.data.items.length > 0 && (
          <div className="divide-y divide-line">
            {pipelines.data.items.map((pipe) => {
              const total = pipe.items.length;
              const analyzed = pipe.items.filter((i) => i.competitorRunId !== null).length;
              const written = pipe.items.filter((i) => i.articleId !== null).length;
              return (
                <div key={pipe.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <Link
                      href={`/pipeline/${encodeURIComponent(pipe.id)}`}
                      className="font-semibold text-text hover:text-accent hover:underline"
                    >
                      {pipe.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted">
                      Lượt từ khóa #{pipe.researchRunId} · {total} cụm đã chọn · {analyzed} đã soi đối thủ · {written} đã tạo bài · Cập nhật{" "}
                      {new Date(pipe.updatedAt).toLocaleString("vi-VN")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/pipeline/${encodeURIComponent(pipe.id)}`} className={primary}>
                      Mở quy trình →
                    </Link>
                    <button
                      type="button"
                      className={button}
                      disabled={deletingId === pipe.id}
                      onClick={() => void onDelete(pipe)}
                    >
                      {deletingId === pipe.id ? "Đang xóa…" : "Xóa"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {pipelines.data && (
          <Pagination
            total={pipelines.data.total}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(0);
            }}
          />
        )}
      </Card>
    </div>
  );
}

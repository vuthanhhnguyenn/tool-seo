"use client";

import {
  AUTO_FRAME,
  CreateRunResultSchema,
  type CreatePipeline,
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
import { anything, jsonBody, useList } from "@/lib/use-load";
import { button, Card, field, Pagination, primary, Problem, Spinner } from "../../_components/ui";
import { FrameField, SheetHint } from "../../writing/_components/frame-field";
import { ModelPicker } from "../../writing/_components/model-picker";
import { PastReadingChoice, ReadingCostHint, usePastReading } from "../../writing/_components/past-reading";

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
  const pipelines = useList(PipelinePageSchema, `pipelines?${query.toString()}`);
  const runs = useList(RunsPageSchema, "research/runs?limit=50&offset=0");
  const groups = useList(GroupsSchema, "catalog/groups");

  const availableRuns = (runs.data?.items ?? []).filter((r) => r.status !== "failed");
  const defaultGroupId =
    groups.data?.find((g) => /tất cả|tat ca/i.test(g.name))?.id ?? groups.data?.[0]?.id ?? null;

  const [mode, setMode] = useState<"ready" | "new" | "existing">("ready");
  const [focus, setFocus] = useState("");
  const [related, setRelated] = useState("");
  const [facts, setFacts] = useState("");
  const pastReading = usePastReading(focus, mode === "ready");
  const [until, setUntil] = useState<"outline" | "draft">("outline");
  const [pageType, setPageType] = useState<"blog" | "product">("blog");
  const [frame, setFrame] = useState<string>(AUTO_FRAME);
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

  async function openNew(body: CreatePipeline) {
    const created = await callBe(SeoPipelineSchema, "pipelines", jsonBody("POST", body));
    router.push(`/pipeline/${encodeURIComponent(created.id)}`);
  }

  const createPipelineAndOpen = (runId: number, fallbackLabel: string) =>
    openNew({ name: name.trim() || fallbackLabel, researchRunId: runId });

  async function startReady() {
    const focusKeyword = focus.trim();
    const keywords = related.split(/[\r\n,;]+/).map((k) => k.trim()).filter(Boolean).slice(0, 50);
    setBusy(true);
    setError(null);
    try {
      const competitorRunId = await pastReading.use(focusKeyword);
      await openNew({ name: focusKeyword, focusKeyword, keywords, competitorRunId, auto: { until, pageType, frame, facts } });
    } catch (cause) {
      setError(errorMessage(cause));
      setBusy(false);
    }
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
    if (mode === "ready") return startReady();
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
        <div className="segmented segmented-scroll sm:w-fit">
          <button
            type="button"
            aria-pressed={mode === "ready"}
            disabled={busy}
            onClick={() => {
              setMode("ready");
              setError(null);
              setSimilar(null);
            }}
          >
            Từ khóa đã nghiên cứu
          </button>
          <button
            type="button"
            aria-pressed={mode === "new"}
            disabled={busy}
            onClick={() => {
              setMode("new");
              setError(null);
              setSimilar(null);
            }}
          >
            Nghiên cứu từ khóa mới
          </button>
          <button
            type="button"
            aria-pressed={mode === "existing"}
            disabled={busy}
            onClick={() => {
              setMode("existing");
              setError(null);
              setSimilar(null);
            }}
          >
            Lượt đã nghiên cứu ({availableRuns.length})
          </button>
        </div>

        <form onSubmit={onSubmit} className="grid gap-4">
          {mode === "ready" ? (
            <>
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-[1.2fr_1.4fr_1fr_1fr]">
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Từ khóa chính</span>
                  <input
                    type="text"
                    className={field}
                    value={focus}
                    maxLength={200}
                    disabled={busy}
                    placeholder="Ví dụ: tiêu chuẩn FEFCO"
                    onChange={(e) => setFocus(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Từ khóa phụ (không bắt buộc, cách nhau dấu phẩy)</span>
                  <input
                    type="text"
                    className={field}
                    value={related}
                    disabled={busy}
                    placeholder="Để trống thì tool tự lấy từ bài đối thủ"
                    onChange={(e) => setRelated(e.target.value)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">Kiểu trang</span>
                  <select
                    className={field}
                    value={pageType}
                    disabled={busy}
                    onChange={(e) => setPageType(e.target.value as "blog" | "product")}
                  >
                    <option value="blog">Bài viết kiến thức</option>
                    <option value="product">Trang sản phẩm, danh mục</option>
                  </select>
                </label>
                <FrameField keyword={focus} pageType={pageType} value={frame} disabled={busy} onChange={(next, type) => {
                  setFrame(next);
                  if (type) setPageType(type);
                }} />
              </div>
              <SheetHint keyword={focus} />
              <div className="grid gap-4 md:grid-cols-2">
                <ModelPicker flow="competitors" disabled={busy} label="AI đọc bài top và nguồn nước ngoài" />
                <ModelPicker disabled={busy} label="AI lập dàn ý và viết bài" />
              </div>
              <ReadingCostHint />
              <PastReadingChoice reading={pastReading} disabled={busy} />
              <label className="flex flex-col gap-1 text-sm">
                <span className="font-medium">Thông tin riêng Hupuna cho bài này</span>
                <textarea
                  rows={3}
                  className={field}
                  value={facts}
                  maxLength={2000}
                  disabled={busy}
                  placeholder="Giá, quy cách, thời gian giao, chính sách, đơn hàng thực tế…"
                  onChange={(e) => setFacts(e.target.value)}
                />
                <span className="text-xs text-muted">Nên điền, vì đây là phần bài của đối thủ không có. Để trống thì bài chỉ có kiến thức chung.</span>
              </label>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="segmented segmented-scroll max-w-full" role="group" aria-label="Chạy tới đâu">
                  <button type="button" aria-pressed={until === "outline"} disabled={busy} onClick={() => setUntil("outline")}>
                    Dừng ở dàn ý để tôi duyệt
                  </button>
                  <button type="button" aria-pressed={until === "draft"} disabled={busy} onClick={() => setUntil("draft")}>
                    Viết luôn cả bài
                  </button>
                </div>
                <button type="submit" className={primary} disabled={busy || !focus.trim()}>
                  {busy ? "Đang bắt đầu…" : "Đọc bài top và viết"}
                </button>
              </div>
              <p className="text-xs text-muted">
                Tool đọc hết các bài đang đứng top Google Việt Nam, tìm thêm nguồn nước ngoài chính thống và điểm mới bài tiếng Việt chưa nói, rồi lập dàn ý và viết bài. Mỗi từ khóa tốn 4 đến 6 lượt tra Google.
              </p>
            </>
          ) : mode === "new" ? (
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
                {busy ? "Đang khởi chạy…" : "Nghiên cứu & Bắt đầu"}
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
                {busy ? "Đang tạo…" : "Bắt đầu quy trình"}
              </button>
            </div>
          )}
        </form>

        {similar && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent/8 px-3 py-2.5 text-sm text-accent">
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
                Dùng lại lượt #{similar.runId}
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
              : "Chưa có quy trình nào. Nhập từ khóa ở trên để bắt đầu."}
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
                  <div className="min-w-0 flex-1 basis-64">
                    <Link
                      href={`/pipeline/${encodeURIComponent(pipe.id)}`}
                      className="font-semibold text-text hover:text-accent hover:underline"
                    >
                      {pipe.name}
                    </Link>
                    <p className="mt-0.5 text-xs text-muted">
                      {pipe.researchRunId ? `Lượt từ khóa #${pipe.researchRunId} · ${total} cụm đã chọn` : "Từ khóa đã nghiên cứu"} · {analyzed} đã soi đối thủ · {written} đã tạo bài · Cập nhật{" "}
                      {new Date(pipe.updatedAt).toLocaleString("vi-VN")}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Link href={`/pipeline/${encodeURIComponent(pipe.id)}`} className={button}>
                      Mở quy trình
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

"use client";

import {
  AddManualCandidatesResultSchema,
  AiEditReferenceOutlineResultSchema,
  ApprovedKeywordHandoffSchema,
  CandidateListSchema,
  CompetitorRunSchema,
  CompetitorRunsResponseSchema,
  CompetitorWorkspaceSchema,
  CreateJobResponseSchema,
  JobStatusSchema,
  MAX_COMPETITOR_URLS_PER_RUN,
  PageClassificationSchema,
  ReferenceOutlineDtoSchema,
  ReviewEstimateSchema,
  ReviewStartedSchema,
  effective,
  isEdited,
  isLongTailKeyword,
  type AiEditReferenceOutlineResult,
  type AiEditReferenceOutlineTarget,
  type ApprovedKeywordHandoff,
  type CandidateDecision,
  type CompetitorWorkspace,
  type ContentType,
  type Intent,
  type KeywordCandidateDto,
  type PageKind,
  type RecommendationLabel,
  type ReferenceOutlineDto,
  type ReferenceOutlineGroup,
  type ReferenceOutlineOption,
  type ReferenceOutlineSection,
  type ReviewEstimate,
} from "@seo/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { callBe, errorMessage } from "@/lib/be-client";
import { FromResearch } from "./from-research";
import { AiOverviewPanel } from "./ai-overview-panel";
import { CompetitorDomainsTree } from "./competitor-domains-tree";
import { buildCandidatesCsv } from "./overview-metrics";
import { SemanticKeywordsPanel } from "./semantic-keywords-panel";
import { SendToWritingModal } from "./send-to-writing-modal";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import {
  CALL_STATUS_LABELS,
  CONSENSUS_LABELS,
  CONTENT_TYPE_LABELS,
  DECISION_LABELS,
  INTENT_LABELS,
  OUTLINE_GROUP_LABELS,
  PAGE_KIND_LABELS,
  RECOMMENDATION_LABELS,
  ROUND_STATUS_LABELS,
  RUN_STATUS_LABELS,
  SOURCE_LABELS,
  VERDICT_LABELS,
  filterCompetitorItems,
  normalizeOutlineOptions,
  parseManualKeywordLines,
  type CompetitorFilter,
} from "./workspace-helpers";

type TabId =
  | "overview"
  | "competitors"
  | "candidates"
  | "outline"
  | "approved";

const primaryBtn =
  "rounded-md bg-accent px-3.5 py-2 text-sm font-medium text-on-accent hover:bg-accent/90 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryBtn =
  "rounded-md border border-line bg-surface px-3 py-1.5 text-sm font-medium text-text hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50";
const fieldCls =
  "rounded-md border border-line bg-surface px-3 py-2 text-sm text-text focus:border-accent";

const ALL_KINDS = Object.keys(PAGE_KIND_LABELS) as PageKind[];
const ALL_INTENTS = Object.keys(INTENT_LABELS) as Intent[];
const ALL_CONTENT_TYPES = Object.keys(CONTENT_TYPE_LABELS) as ContentType[];

function JobProgressBar({
  jobId,
  label,
  onFinished,
}: {
  jobId: string;
  label: string;
  onFinished: (completed: boolean, result?: unknown, error?: string) => void;
}) {
  const active = useCallback(
    (job: { state: string }) =>
      ["waiting", "active", "delayed", "unknown"].includes(job.state),
    [],
  );
  const job = useLoad(JobStatusSchema, `jobs/${jobId}`, active, 1500);
  const [retries, setRetries] = useState(0);

  useEffect(() => {
    if (job.data?.state === "completed") onFinished(true, job.data.result);
    else if (job.data?.state === "failed")
      onFinished(false, undefined, job.data.error);
  }, [job.data?.state, job.data?.result, job.data?.error, onFinished]);

  // Tự kết nối lại khi BE vừa restart / quá tải nhẹ trong lúc crawl 20 trang
  useEffect(() => {
    if (!job.error || retries >= 4) return;
    const timer = globalThis.setTimeout(() => {
      setRetries((r) => r + 1);
      job.reload();
    }, 2500);
    return () => globalThis.clearTimeout(timer);
  }, [job.error, retries, job]);

  if (job.error) {
    if (retries < 4) {
      return (
        <p className="text-sm text-muted">
          <span className="spinner" aria-hidden="true" /> Đang kết nối lại
          backend để tiếp tục theo dõi {label}... ({retries + 1}/4)
        </p>
      );
    }
    return <ErrorBanner message={job.error} retry={job.reload} />;
  }
  if (!job.data)
    return (
      <p className="text-sm text-muted">Đang tải tiến trình {label}...</p>
    );

  const finished = job.data.state === "completed";
  const failed = job.data.state === "failed";
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-text">
      <span className="shrink-0 font-medium">
        {!finished && !failed && <span className="spinner" aria-hidden="true" />}
        {label}: {finished ? "Hoàn tất" : failed ? "Thất bại" : "Đang xử lý"}
      </span>
      <progress
        className="h-2 min-w-24 flex-1 accent-accent"
        value={job.data.progress}
        max={100}
      />
      <span className="shrink-0 text-xs text-muted">
        {job.data.progress}%
      </span>
      {job.data.error && (
        <span className="w-full text-xs text-red-600">{job.data.error}</span>
      )}
    </div>
  );
}

function ErrorBanner({
  message,
  retry,
  onClose,
}: {
  message: string;
  retry?: () => void;
  onClose?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
    >
      <span>{message}</span>
      <div className="flex shrink-0 items-center gap-2">
        {retry && (
          <button
            type="button"
            className="font-medium underline"
            onClick={retry}
          >
            Thử lại
          </button>
        )}
        {onClose && (
          <button
            type="button"
            aria-label="Đóng thông báo"
            className="px-1 font-semibold"
            onClick={onClose}
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

const STORAGE_KEY = "competitor_workspace_state_v1";
const RUNNING_RUN_STATUSES = new Set([
  "serp_loading",
  "sitemap_loading",
  "domain_loading",
  "queued",
  "crawling",
  "analyzing",
]);

export function CompetitorDashboard({ initialRunId = null, initialJobId = null }: { initialRunId?: number | null; initialJobId?: string | null }) {
  const [mode, setMode] = useState<"keyword" | "domain" | "research">("keyword");
  const [query, setQuery] = useState("");
  const [domainFilterKeyword, setDomainFilterKeyword] = useState("");
  const [candidateDomainFilter, setCandidateDomainFilter] = useState<string>("all");
  const [runId, setRunId] = useState<number | null>(initialRunId);
  const [activeTab, setActiveTab] = useState<TabId>("overview");
  const [jobState, setJobState] = useState<{
    id: string;
    label: string;
  } | null>(initialJobId ? { id: initialJobId, label: "Lấy SERP & đọc sitemap đối thủ" } : null);
  const [hydratedState, setHydratedState] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmDeleteRun, setConfirmDeleteRun] = useState(false);
  const [deletingRun, setDeletingRun] = useState(false);
  const [enrichingVolume, setEnrichingVolume] = useState(false);
  const [sendWritingCtx, setSendWritingCtx] = useState<{
    option: ReferenceOutlineOption | null;
    title: string | null;
  } | null>(null);

  const runsList = useLoad(
    CompetitorRunsResponseSchema,
    "competitors/runs?limit=15&offset=0",
  );
  const activeRunId = runId ?? runsList.data?.items[0]?.id ?? null;

  const workspace = useLoad(
    CompetitorWorkspaceSchema,
    activeRunId
      ? `competitors/runs/${activeRunId}/workspace`
      : "competitors/runs/0/workspace",
  );
  const candidates = useLoad(
    CandidateListSchema,
    activeRunId
      ? `competitors/runs/${activeRunId}/candidates?limit=200&offset=0`
      : "competitors/runs/0/candidates?limit=1&offset=0",
  );

  const { reload: reloadRuns } = runsList;
  const { reload: reloadWorkspace } = workspace;
  const { reload: reloadCandidates } = candidates;
  const refresh = useCallback(() => {
    reloadRuns();
    reloadWorkspace();
    reloadCandidates();
  }, [reloadRuns, reloadWorkspace, reloadCandidates]);

  // Khôi phục runId, tab và job đang chạy từ sessionStorage khi quay lại từ trang khác
  useEffect(() => {
    const id = globalThis.setTimeout(() => {
      try {
        const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as {
            runId?: number | null;
            activeTab?: TabId;
            jobState?: { id: string; label: string } | null;
          };
          if (!initialRunId && typeof saved.runId === "number") {
            setRunId(saved.runId);
          }
          if (saved.activeTab) {
            setActiveTab(saved.activeTab);
          }
          if (!initialJobId && saved.jobState?.id) {
            setJobState(saved.jobState);
          }
        }
      } catch {
        // Bỏ qua nếu sessionStorage lỗi
      } finally {
        setHydratedState(true);
      }
    }, 0);
    return () => globalThis.clearTimeout(id);
  }, [initialRunId, initialJobId]);

  // Lưu trạng thái hiện tại để không bị mất khi chuyển sang mục khác rồi quay lại
  useEffect(() => {
    if (!hydratedState) return;
    try {
      globalThis.sessionStorage?.setItem(
        STORAGE_KEY,
        JSON.stringify({ runId, activeTab, jobState }),
      );
    } catch {
      // ignore storage quota errors
    }
  }, [hydratedState, runId, activeTab, jobState]);

  const backendRunning = Boolean(
    workspace.data &&
      (RUNNING_RUN_STATUSES.has(workspace.data.run.status) ||
        workspace.data.latestRound?.status === "queued" ||
        workspace.data.latestRound?.status === "running"),
  );

  // Tự động poll khi backend vẫn đang chạy ngầm (kể cả khi mất jobState trên trình duyệt)
  useEffect(() => {
    if (!backendRunning || jobState) return;
    const timer = globalThis.setInterval(() => {
      refresh();
    }, 2500);
    return () => globalThis.clearInterval(timer);
  }, [backendRunning, jobState, refresh]);

  const handleJobFinished = useCallback(
    (completed: boolean, result?: unknown, error?: string) => {
      if (
        completed &&
        typeof result === "object" &&
        result !== null &&
        "nextJobId" in result &&
        typeof result.nextJobId === "string"
      ) {
        const nextLabel =
          "nextLabel" in result &&
          typeof result.nextLabel === "string" &&
          result.nextLabel.trim()
            ? result.nextLabel
            : "Phân tích & trích xuất từ khóa";
        setJobState({
          id: result.nextJobId,
          label: nextLabel,
        });
        refresh();
        return;
      }
      if (!completed) {
        setProblem(
          `Tác vụ "${jobState?.label ?? "nền"}" thất bại.${error ? ` Lý do: ${error}` : ""}`,
        );
      }
      setJobState(null);
      refresh();
    },
    [refresh, jobState?.label],
  );

  async function startResearch() {
    if (!query.trim()) {
      setProblem(
        mode === "keyword"
          ? "Nhập từ khóa tiếng Việt cần nghiên cứu."
          : "Nhập domain đối thủ (ví dụ: tiephongplastic.com).",
      );
      return;
    }
    setProblem(null);
    setNotice(null);
    setJobState(null);
    setIsSubmitting(true);
    try {
      const run = await callBe(
        CompetitorRunSchema,
        "competitors/runs/direct",
        jsonBody("POST", {
          query: query.trim(),
          mode,
          ...(mode === "domain" && domainFilterKeyword.trim()
            ? { filterKeyword: domainFilterKeyword.trim() }
            : {}),
        }),
      );
      setRunId(run.id);
      setCandidateDomainFilter("all");
      setActiveTab("overview");

      if (mode === "domain") {
        const job = await callBe(
          CreateJobResponseSchema,
          `competitors/runs/${run.id}/domain-keywords`,
          jsonBody("POST", {}),
        );
        setJobState({
          id: job.jobId,
          label: "Đọc sitemap & phân tích domain đối thủ",
        });
      } else {
        const serp = await callBe(
          CreateJobResponseSchema,
          `competitors/runs/${run.id}/serp`,
          jsonBody("POST", {}),
        );
        setJobState({
          id: serp.jobId,
          label: "Lấy SERP & đọc sitemap đối thủ",
        });
      }
      refresh();
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setIsSubmitting(false);
    }
  }

  async function deleteActiveRun() {
    if (!activeRunId) return;
    setDeletingRun(true);
    setProblem(null);
    try {
      await callBe(anything, `competitors/runs/${activeRunId}`, {
        method: "DELETE",
      });
      const remaining = (runsList.data?.items ?? []).filter(
        (r) => r.id !== activeRunId,
      );
      setRunId(remaining[0]?.id ?? null);
      setJobState(null);
      setConfirmDeleteRun(false);
      setNotice(`Đã xóa lượt chạy #${activeRunId}.`);
      refresh();
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setDeletingRun(false);
    }
  }

  async function enrichFreeVolume() {
    if (!activeRunId) return;
    setEnrichingVolume(true);
    setProblem(null);
    try {
      const res = await callBe(
        anything,
        `competitors/runs/${activeRunId}/candidates/enrich-volume`,
        jsonBody("POST", {}),
      );
      const count =
        typeof res === "object" &&
        res !== null &&
        "enriched" in res &&
        typeof (res as { enriched: unknown }).enriched === "number"
          ? (res as { enriched: number }).enriched
          : 0;
      setNotice(
        count > 0
          ? `Đã bổ sung lượng tìm miễn phí (KeywordTool / kho Volume) cho ${count} từ khóa.`
          : "Chưa tìm thấy thêm lượng tìm miễn phí cho bộ từ khóa này (có thể KeywordTool giới hạn lượt hoặc từ khóa quá ngách).",
      );
      refresh();
    } catch (cause) {
      setProblem(errorMessage(cause));
    } finally {
      setEnrichingVolume(false);
    }
  }

  function exportCandidatesCsv() {
    if (!wsData || candItems.length === 0) return;
    const csv = buildCandidatesCsv(candItems);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = wsData.run.focusKeyword
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .toLowerCase();
    a.href = url;
    a.download = `competitors-${slug || wsData.run.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setNotice(`Đã xuất ${candItems.length} từ khóa ra file CSV.`);
  }

  function openSendToWritingFromCurrent() {
    if (!wsData) return;
    const opts = wsData.referenceOutline
      ? normalizeOutlineOptions(wsData.referenceOutline)
      : [];
    const opt = opts[0] ?? null;
    setSendWritingCtx({
      option: opt,
      title: opt?.titleOptions[0] ?? null,
    });
  }

  const wsData = activeRunId ? workspace.data : null;
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const candItems = useMemo(
    () => (activeRunId && candidates.data ? candidates.data.items : []),
    [activeRunId, candidates.data],
  );
  const approvedItems = useMemo(
    () => candItems.filter((c) => effective(c.decision) === "approved"),
    [candItems],
  );

  return (
    <div className="flex flex-col gap-5 text-text">
      {/* Header & Search bar */}
      <header className="rounded-2xl border border-[#e3e7f3] bg-white p-5 shadow-xs">
        <div className="flex flex-col gap-3">
          {runsList.data && runsList.data.items.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
                <select
                  aria-label="Chọn lượt chạy"
                  className={`${fieldCls} h-9 min-w-[240px] max-w-full py-0 text-sm sm:max-w-[380px]`}
                  value={activeRunId ?? ""}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    if (next > 0) {
                      setRunId(next);
                      setConfirmDeleteRun(false);
                    }
                  }}
                >
                  {runsList.data.items.map((r) => (
                    <option key={r.id} value={r.id}>
                      #{r.id} ·{" "}
                      {r.researchMode === "domain" && r.secondaryKeywords[0]
                        ? `${r.secondaryKeywords[0]} (${r.focusKeyword})`
                        : r.focusKeyword}{" "}
                      ({RUN_STATUS_LABELS[r.status]})
                    </option>
                  ))}
                </select>

                <div className="flex flex-wrap items-center gap-2">
                  {activeRunId &&
                    (confirmDeleteRun ? (
                      <div className="flex h-9 items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs">
                        <span className="font-medium text-red-800">
                          Xóa #{activeRunId}?
                        </span>
                        <button
                          type="button"
                          disabled={deletingRun}
                          onClick={() => void deleteActiveRun()}
                          className="rounded bg-red-600 px-2 py-0.5 font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                        >
                          {deletingRun ? "Đang xóa..." : "Xác nhận"}
                        </button>
                        <button
                          type="button"
                          disabled={deletingRun}
                          onClick={() => setConfirmDeleteRun(false)}
                          className="rounded border border-red-200 bg-white px-2 py-0.5 text-red-700 hover:bg-red-100"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingRun || backendRunning}
                        onClick={() => setConfirmDeleteRun(true)}
                        className="inline-flex h-9 items-center rounded-lg border border-red-200 bg-white px-3 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                        title="Xóa lượt nghiên cứu đang chọn"
                      >
                        Xóa lượt này
                      </button>
                    ))}

                  {wsData && (
                    <>
                      <button
                        type="button"
                        disabled={candItems.length === 0}
                        onClick={exportCandidatesCsv}
                        className="inline-flex h-9 items-center rounded-lg border border-line bg-surface px-3 text-xs font-medium text-text hover:bg-raised disabled:opacity-40"
                        title="Xuất bảng từ khóa đề xuất sang Excel/CSV"
                      >
                        Xuất CSV
                      </button>
                      <button
                        type="button"
                        onClick={openSendToWritingFromCurrent}
                        className="inline-flex h-9 items-center rounded-lg bg-[#0f1b3d] px-3.5 text-xs font-semibold text-white hover:bg-[#243252]"
                      >
                        Viết bài →
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 lg:flex-nowrap">
            <div className="flex shrink-0 items-center rounded-lg border border-line bg-raised p-1">
              {(["research", "keyword", "domain"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={mode === value}
                  title={
                    value === "research"
                      ? "Chọn từ cụm đã tạo ở Nghiên cứu từ khóa"
                      : value === "keyword"
                        ? "Tìm theo từ khóa (SERP + Sitemap đối thủ)"
                        : "Soi trực tiếp sitemap miễn phí của 1 domain đối thủ"
                  }
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium ${
                    mode === value
                      ? "bg-accent text-white"
                      : "text-muted hover:bg-surface"
                  }`}
                  onClick={() => setMode(value)}
                >
                  {value === "research"
                    ? "Từ cụm đã NC"
                    : value === "keyword"
                      ? "Từ khóa"
                      : "Domain"}
                </button>
              ))}
            </div>

            {mode === "research" ? (
              <FromResearch
                onStarted={(id, jobId) => {
                  setRunId(id);
                  setCandidateDomainFilter("all");
                  setActiveTab("overview");
                  setProblem(null);
                  setJobState({ id: jobId, label: "Lấy SERP & đọc sitemap đối thủ" });
                  refresh();
                }}
              />
            ) : (
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 sm:flex-nowrap">
                <input
                  aria-label="Từ khóa hoặc domain"
                  className={`${fieldCls} h-10 min-w-[180px] flex-1 py-0`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void startResearch();
                  }}
                  placeholder={
                    mode === "keyword"
                      ? "Nhập từ khóa tiếng Việt (ví dụ: hộp carton đóng hàng)..."
                      : "Nhập domain đối thủ (vd: cartongiare.com)..."
                  }
                />
                {mode === "domain" && (
                  <input
                    aria-label="Từ khóa lọc chủ đề (tùy chọn)"
                    className={`${fieldCls} h-10 w-full min-w-[160px] py-0 sm:w-48 xl:w-56`}
                    value={domainFilterKeyword}
                    onChange={(e) => setDomainFilterKeyword(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void startResearch();
                    }}
                    placeholder="Lọc chủ đề (vd: hộp carton)..."
                  />
                )}
                <button
                  type="button"
                  className={`${primaryBtn} h-10 shrink-0 whitespace-nowrap`}
                  disabled={isSubmitting || jobState !== null}
                  onClick={() => void startResearch()}
                >
                  {(isSubmitting || jobState !== null) && (
                    <span className="spinner" aria-hidden="true" />
                  )}
                  {jobState
                    ? "Đang xử lý..."
                    : isSubmitting
                      ? "Đang gửi..."
                      : "Tìm & phân tích"}
                </button>
              </div>
            )}
          </div>

          {mode === "domain" && (
            <p className="mt-2 text-xs text-muted">
              Miễn phí 100%: hệ thống tự đọc <code>robots.txt</code> và{" "}
              <code>sitemap.xml</code> của domain đối thủ để lọc các trang con
              viết về chủ đề cần soi, crawl chi tiết và trích xuất từ khóa đề
              xuất.
            </p>
          )}

          {/* Recent searches chip bar (AIKTP style) */}
          {runsList.data && runsList.data.items.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
              <span className="mr-1 text-muted">Tìm gần đây:</span>
              {runsList.data.items.slice(0, 6).map((r) => {
                const isActive = r.id === activeRunId;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setRunId(r.id);
                      setConfirmDeleteRun(false);
                    }}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                      isActive
                        ? "bg-[#0f1b3d] text-white"
                        : "border border-line bg-raised text-text hover:border-accent"
                    }`}
                  >
                    {r.focusKeyword}
                  </button>
                );
              })}
            </div>
          )}
        </header>

        {jobState && (
          <div className="rounded-xl border border-accent/30 bg-surface px-4 py-3 shadow-xs">
            <JobProgressBar
              key={jobState.id}
              jobId={jobState.id}
              label={jobState.label}
              onFinished={handleJobFinished}
            />
          </div>
        )}

        {!jobState && backendRunning && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#d6dcff] bg-[#f6f8ff] px-4 py-3 text-sm text-[#243459]">
            <span>
              Hệ thống vẫn đang xử lý ngầm (
              <strong>
                {workspace.data?.latestRound?.status === "running" ||
                workspace.data?.latestRound?.status === "queued"
                  ? "Đánh giá bằng nhiều AI"
                  : RUN_STATUS_LABELS[workspace.data?.run.status ?? "analyzing"]}
              </strong>
              ). Trang sẽ tự động cập nhật khi hoàn tất.
            </span>
            <button
              type="button"
              onClick={refresh}
              className="text-xs font-medium text-[#3b8cff] hover:underline"
            >
              Làm mới ngay
            </button>
          </div>
        )}

        {problem && (
          <ErrorBanner message={problem} onClose={() => setProblem(null)} />
        )}
        {notice && (
          <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">
            <span>{notice}</span>
            <button
              type="button"
              className="px-1 font-semibold"
              aria-label="Đóng thông báo"
              onClick={() => setNotice(null)}
            >
              ×
            </button>
          </div>
        )}

        {/* Navigation tabs */}
        <nav
          role="tablist"
          aria-label="Các mục nghiên cứu đối thủ"
          className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-xs"
        >
          {(
            [
              ["overview", "Tổng quan", null],
              [
                "competitors",
                "Đối thủ & Trang con",
                wsData
                  ? (wsData.domains?.length ?? 0) > 0
                    ? `${wsData.domains?.length ?? 0} web · ${wsData.pages.length}`
                    : wsData.run.researchMode === "domain" &&
                        wsData.domainKeywords.length > 0
                      ? wsData.domainKeywords.length
                      : wsData.serpResults.length
                  : null,
              ],
              [
                "candidates",
                "Từ khóa đề xuất",
                wsData ? wsData.candidateStats.total : null,
              ],
              [
                "outline",
                "Dàn ý tham khảo",
                wsData?.referenceOutline
                  ? wsData.referenceOutline.outline.sections.length
                  : null,
              ],
              [
                "approved",
                "Đã duyệt",
                wsData ? wsData.candidateStats.approved : null,
              ],
            ] as const
          ).map(([id, label, count]) => (
            <button
              key={id}
              id={`competitor-tab-${id}`}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              aria-controls="competitor-tabpanel"
              className={`flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${
                activeTab === id
                  ? "bg-accent text-white"
                  : "text-text hover:bg-raised"
              }`}
              onClick={() => setActiveTab(id)}
            >
              <span>{label}</span>
              {count !== null && (
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${
                    activeTab === id
                      ? "bg-white/20 text-white"
                      : "bg-raised text-text"
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          ))}
        </nav>

        {/* Main content area */}
        <div
          id="competitor-tabpanel"
          role="tabpanel"
          aria-label="Nội dung mục đang chọn"
        >
          {activeRunId === null ? (
            <div className="rounded-xl border border-dashed border-line bg-surface px-6 py-12 text-center">
              <p className="text-base font-medium text-text">
                Nhập một từ khóa tiếng Việt hoặc domain đối thủ để bắt đầu
              </p>
              <p className="mt-2 text-sm text-muted">
                Hệ thống sẽ tự động lấy SERP, phân loại từng trang đối thủ, trích
                xuất từ khóa ứng viên có nguồn và cho phép đánh giá bằng nhiều AI
                độc lập.
              </p>
            </div>
          ) : workspace.error ? (
            <div className="flex flex-col gap-2">
              <ErrorBanner message={workspace.error} retry={workspace.reload} />
              <p className="text-sm text-muted">
                Nếu lượt chạy này không còn, bạn có thể{" "}
                <button
                  type="button"
                  className="link"
                  onClick={() => setRunId(null)}
                >
                  Chọn lượt khác
                </button>{" "}
                hoặc{" "}
                <Link href="/competitors" className="link">
                  về đầu danh sách lượt
                </Link>
                .
              </p>
            </div>
          ) : !wsData ? (
            <div className="rounded-xl border border-line bg-surface px-6 py-8">
              <div
                role="status"
                aria-label="Đang tải dữ liệu nghiên cứu"
                className="flex flex-col gap-2"
              >
                <div className="skeleton h-4 w-48" />
                <div className="skeleton h-4 w-72" />
                <div className="skeleton h-4 w-60" />
              </div>
            </div>
          ) : activeTab === "overview" ? (
            <OverviewTab
              workspace={wsData}
              candidates={candItems}
              enrichingVolume={enrichingVolume}
              onEnrichVolume={() => void enrichFreeVolume()}
              onGoTab={setActiveTab}
              onSendToWriting={openSendToWritingFromCurrent}
            />
          ) : activeTab === "competitors" ? (
            <CompetitorsTab
              workspace={wsData}
              candidates={candItems}
              busy={jobState !== null}
              onDomainAdded={(jobId, domain) => {
                setJobState({
                  id: jobId,
                  label: `Đọc sitemap & crawl ${domain}`,
                });
                refresh();
              }}
              onFilterCandidatesByDomain={(dom) => {
                setCandidateDomainFilter(dom);
                setActiveTab("candidates");
              }}
              onUpdated={refresh}
              onError={setProblem}
              onNotice={setNotice}
            />
          ) : activeTab === "candidates" ? (
            <CandidatesTab
              workspace={wsData}
              candidates={candItems}
              domainFilter={candidateDomainFilter}
              onDomainFilterChange={setCandidateDomainFilter}
              loading={!candidates.data && !candidates.error}
              error={candidates.error}
              retry={candidates.reload}
              busy={jobState !== null}
              onReviewStarted={(jobId) => {
                setJobState({ id: jobId, label: "Đánh giá đa AI & tổng hợp dàn ý" });
                refresh();
              }}
              onOpenOutline={() => setActiveTab("outline")}
              onUpdated={refresh}
              onError={setProblem}
              onNotice={setNotice}
            />
          ) : activeTab === "outline" ? (
            <ReferenceOutlineTab
              runId={wsData.run.id}
              outline={wsData.referenceOutline}
              candidates={candItems}
              busy={jobState !== null}
              onOutlineStarted={(jobId) => {
                setJobState({ id: jobId, label: "Tổng hợp dàn ý tham khảo" });
                refresh();
              }}
              onUpdated={refresh}
              onGoApproved={() => setActiveTab("approved")}
              onError={setProblem}
              onNotice={setNotice}
              onSendToWriting={(option, title) =>
                setSendWritingCtx({ option, title })
              }
            />
          ) : (
            <ApprovedTab
              runId={wsData.run.id}
              approved={approvedItems}
              onUpdated={refresh}
              onError={setProblem}
              onNotice={setNotice}
              onSendToWriting={() => {
                const opts = wsData.referenceOutline
                  ? normalizeOutlineOptions(wsData.referenceOutline)
                  : [];
                const opt = opts[0] ?? null;
                setSendWritingCtx({
                  option: opt,
                  title: opt?.titleOptions[0] ?? null,
                });
              }}
            />
          )}
        </div>

      {wsData && (
        <SendToWritingModal
          open={sendWritingCtx !== null}
          onClose={() => setSendWritingCtx(null)}
          focusKeyword={
            wsData.run.researchMode === "domain"
              ? wsData.run.secondaryKeywords[0] ||
                (approvedItems[0] ? effective(approvedItems[0].keyword) : "")
              : wsData.run.focusKeyword
          }
          approvedKeywords={approvedItems}
          activeOption={sendWritingCtx?.option ?? null}
          selectedTitle={sendWritingCtx?.title ?? null}
          semanticItems={wsData.semanticKeywords?.items ?? []}
          competitorRunId={wsData.run.id}
        />
      )}
    </div>
  );
}

function OverviewTab({
  workspace,
  candidates,
  enrichingVolume,
  onEnrichVolume,
  onGoTab,
  onSendToWriting,
}: {
  workspace: CompetitorWorkspace;
  candidates: KeywordCandidateDto[];
  enrichingVolume: boolean;
  onEnrichVolume: () => void;
  onGoTab: (tab: TabId) => void;
  onSendToWriting: () => void;
}) {
  const { run, pages, latestRound } = workspace;
  const crawlFailed = pages.filter((p) => Boolean(p.crawlError)).length;

  return (
    <div className="flex flex-col gap-5">
      {run.status === "failed" && run.error && (
        <ErrorBanner message={`Lượt chạy thất bại: ${run.error}`} />
      )}
      {run.status === "partial" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Kết quả một phần: một số trang đối thủ không crawl được (
          {crawlFailed} trang lỗi). Dữ liệu đã lấy được vẫn giữ nguyên.
        </div>
      )}

      {/* AIKTP-style 2-column Executive Dashboard */}
      <AiOverviewPanel
        workspace={workspace}
        candidates={candidates}
        enrichingVolume={enrichingVolume}
        onEnrichVolume={onEnrichVolume}
        onGoTab={onGoTab}
        onSendToWriting={onSendToWriting}
      />

      {/* Compact status footer: Latest multi-AI review + collapsible system notes */}
      {(latestRound || run.notes.length > 0) && (
        <section className="flex flex-col gap-2 rounded-2xl border border-[#dfe8fb] bg-white px-4 py-3 text-xs shadow-xs">
          {latestRound && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[#43547d]">
                <span className="font-semibold text-[#0f1b3d]">
                  Đánh giá đa AI #{latestRound.id}:
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                  {ROUND_STATUS_LABELS[latestRound.status]}
                </span>
                <span>
                  {latestRound.candidateCount} ứng viên ·{" "}
                  {latestRound.calls.filter((c) => c.status === "ok").length}/
                  {latestRound.calls.length} lô đạt
                </span>
                {latestRound.error && (
                  <span className="text-amber-700">· {latestRound.error}</span>
                )}
              </div>
              <button
                type="button"
                className="font-semibold text-[#1f6bff] hover:underline"
                onClick={() => onGoTab("candidates")}
              >
                Mở bảng từ khóa →
              </button>
            </div>
          )}

          {run.notes.length > 0 && (
            <details className="text-muted">
              <summary className="cursor-pointer font-medium text-[#53648c]">
                Ghi chú hệ thống ({run.notes.length})
              </summary>
              <ul className="mt-1.5 list-disc space-y-1 pl-5 text-[#43547d]">
                {run.notes.map((note, idx) => (
                  <li key={idx}>{note}</li>
                ))}
              </ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}

function CompetitorsTab({
  workspace,
  candidates,
  busy,
  onDomainAdded,
  onFilterCandidatesByDomain,
  onUpdated,
  onError,
  onNotice,
}: {
  workspace: CompetitorWorkspace;
  candidates: KeywordCandidateDto[];
  busy: boolean;
  onDomainAdded: (jobId: string, domain: string) => void;
  onFilterCandidatesByDomain: (domain: string) => void;
  onUpdated: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [filter, setFilter] = useState<CompetitorFilter>({
    kind: "all",
    intent: "all",
    hideIrrelevant: false,
  });
  const [savingId, setSavingId] = useState<number | null>(null);
  const [reextracting, setReextracting] = useState(false);
  const [viewMode, setViewMode] = useState<"tree" | "flat">("tree");
  const hasDomains = (workspace.domains?.length ?? 0) > 0;

  // Legacy DataForSEO domain runs (before free sitemap mode)
  if (
    workspace.run.researchMode === "domain" &&
    !hasDomains &&
    workspace.domainKeywords.length > 0
  ) {
    return (
      <section className="overflow-hidden rounded-xl border border-line bg-surface">
        <header className="border-b border-line px-5 py-4">
          <h2 className="text-base font-semibold">
            Từ khóa đang xếp hạng của {workspace.run.focusKeyword}
          </h2>
          <p className="mt-1 text-xs text-muted">
            Nguồn: DataForSEO Labs Ranked Keywords · Google Việt Nam · chỉ hiển
            thị số liệu do API trả về.
          </p>
        </header>
        {workspace.domainKeywords.length === 0 ? (
          <p className="p-8 text-center text-sm text-muted">
            Chưa có dữ liệu keyword cho domain này.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left text-sm">
              <thead className="bg-raised text-xs text-muted">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Từ khóa</th>
                  <th className="px-4 py-2.5 font-medium">Vị trí</th>
                  <th className="px-4 py-2.5 font-medium">Lượt tìm</th>
                  <th className="px-4 py-2.5 font-medium">URL xếp hạng</th>
                  <th className="px-4 py-2.5 font-medium">Thời điểm lấy</th>
                </tr>
              </thead>
              <tbody>
                {workspace.domainKeywords.map((dk) => (
                  <tr key={dk.id} className="border-t border-line">
                    <td className="px-4 py-2.5 font-medium">{dk.keyword}</td>
                    <td className="px-4 py-2.5">#{dk.rankGroup}</td>
                    <td className="px-4 py-2.5">
                      {dk.searchVolume !== null
                        ? dk.searchVolume.toLocaleString("vi-VN")
                        : "Chưa có dữ liệu"}
                    </td>
                    <td className="max-w-sm truncate px-4 py-2.5">
                      <a
                        href={dk.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent hover:underline"
                      >
                        {dk.title || dk.url}
                      </a>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-muted">
                      {new Date(dk.fetchedAt).toLocaleDateString("vi-VN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    );
  }

  const items = filterCompetitorItems(workspace, filter);

  async function updateClassification(
    pageId: number,
    patch: { kind?: PageKind; intent?: Intent | null; reset?: boolean },
  ) {
    setSavingId(pageId);
    try {
      await callBe(
        PageClassificationSchema,
        `competitors/pages/${pageId}/classification`,
        jsonBody("PATCH", patch),
      );
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSavingId(null);
    }
  }

  async function reextractCandidates() {
    setReextracting(true);
    try {
      await callBe(
        anything,
        `competitors/runs/${workspace.run.id}/candidates/extract`,
        jsonBody("POST", {}),
      );
      onNotice("Đã cập nhật lại danh sách từ khóa ứng viên theo phân loại trang.");
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setReextracting(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {hasDomains && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex rounded-lg border border-line bg-surface p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("tree")}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === "tree"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-text"
              }`}
            >
              Cây Website &amp; Sitemap ({workspace.domains?.length ?? 0} đối thủ)
            </button>
            <button
              type="button"
              onClick={() => setViewMode("flat")}
              className={`rounded-md px-3 py-1.5 font-medium transition ${
                viewMode === "flat"
                  ? "bg-accent text-white"
                  : "text-muted hover:text-text"
              }`}
            >
              Danh sách SERP phẳng ({workspace.serpResults.length})
            </button>
          </div>
        </div>
      )}

      {hasDomains && viewMode === "tree" ? (
        <CompetitorDomainsTree
          workspace={workspace}
          candidates={candidates}
          busy={busy}
          onDomainAdded={onDomainAdded}
          onFilterCandidatesByDomain={onFilterCandidatesByDomain}
          onReextract={() => void reextractCandidates()}
          reextracting={reextracting}
          onError={onError}
          onNotice={onNotice}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <span className="whitespace-nowrap">Loại trang:</span>
            <select
              aria-label="Lọc loại trang"
              className={`${fieldCls} h-9 py-0 text-xs`}
              value={filter.kind}
              onChange={(e) =>
                setFilter((f) => ({
                  ...f,
                  kind: e.target.value as PageKind | "all",
                }))
              }
            >
              <option value="all">Tất cả ({workspace.serpResults.length})</option>
              {ALL_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PAGE_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-muted">
            <span className="whitespace-nowrap">Ý định:</span>
            <select
              aria-label="Lọc ý định"
              className={`${fieldCls} h-9 py-0 text-xs`}
              value={filter.intent}
              onChange={(e) =>
                setFilter((f) => ({
                  ...f,
                  intent: e.target.value as Intent | "all",
                }))
              }
            >
              <option value="all">Tất cả</option>
              {ALL_INTENTS.map((i) => (
                <option key={i} value={i}>
                  {INTENT_LABELS[i]}
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-2 whitespace-nowrap text-xs text-text">
            <input
              type="checkbox"
              checked={filter.hideIrrelevant}
              onChange={(e) =>
                setFilter((f) => ({ ...f, hideIrrelevant: e.target.checked }))
              }
            />
            Ẩn trang không liên quan
          </label>
        </div>

        <button
          type="button"
          className={`${secondaryBtn} h-9 shrink-0 whitespace-nowrap`}
          disabled={reextracting}
          onClick={() => void reextractCandidates()}
        >
          {reextracting && <span className="spinner" aria-hidden="true" />}
          {reextracting ? "Đang trích xuất..." : "Trích xuất lại từ khóa ứng viên"}
        </button>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-8 text-center text-sm text-muted">
          Không có trang đối thủ nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map(({ serp, page, cls, kind, intent }) => {
            const pageHeadings = page
              ? workspace.sections.filter((s) => s.pageId === page.id)
              : [];
            const edited =
              cls !== null && (isEdited(cls.kind) || isEdited(cls.intent));

            const displayUrl = (() => {
              try {
                return decodeURI(serp.url);
              } catch {
                return serp.url;
              }
            })();

            return (
              <article
                key={serp.url}
                className="rounded-xl border border-line bg-surface p-3.5 shadow-xs"
              >
                {/* Row 1: Rank badge + Full-width title + 1-line truncated decoded URL */}
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent/10 text-xs font-semibold text-accent">
                    #{serp.position}
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3
                      className="truncate text-sm font-semibold text-text"
                      title={page?.title || serp.title || serp.domain}
                    >
                      {page?.title || serp.title || serp.domain}
                    </h3>
                    <a
                      href={serp.url}
                      target="_blank"
                      rel="noreferrer"
                      title={displayUrl}
                      className="mt-0.5 block truncate text-xs text-accent hover:underline"
                    >
                      {displayUrl}
                    </a>
                  </div>
                </div>

                {/* Row 2: Compact metadata left + h-8 controls right on 1 horizontal row */}
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 pl-8">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                    {(!page || !cls) && (
                      <>
                        <span className="rounded-full bg-raised px-2 py-0.5 font-medium text-text">
                          {PAGE_KIND_LABELS[kind]}
                        </span>
                        {intent && (
                          <span className="rounded-full bg-accent/10 px-2 py-0.5 text-accent">
                            {INTENT_LABELS[intent]}
                          </span>
                        )}
                      </>
                    )}
                    {cls && (
                      <span>
                        Độ tin cậy {Math.round(cls.confidence * 100)}% (
                        {cls.method === "ai" ? "AI" : "Theo luật"})
                      </span>
                    )}
                    {page?.wordCount !== null &&
                      page?.wordCount !== undefined && (
                        <span>
                          · {page.wordCount.toLocaleString("vi-VN")} từ ·{" "}
                          {pageHeadings.length} heading
                        </span>
                      )}
                    {edited && (
                      <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                        Đã sửa
                      </span>
                    )}
                  </div>

                  {page && cls && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`Đổi loại trang cho ${serp.domain}`}
                        className={`${fieldCls} h-8 py-0 text-xs`}
                        disabled={savingId === page.id}
                        value={kind}
                        onChange={(e) =>
                          void updateClassification(page.id, {
                            kind: e.target.value as PageKind,
                          })
                        }
                      >
                        {ALL_KINDS.map((k) => (
                          <option key={k} value={k}>
                            {PAGE_KIND_LABELS[k]}
                          </option>
                        ))}
                      </select>

                      <select
                        aria-label={`Đổi ý định cho ${serp.domain}`}
                        className={`${fieldCls} h-8 py-0 text-xs`}
                        disabled={savingId === page.id}
                        value={intent ?? ""}
                        onChange={(e) =>
                          void updateClassification(page.id, {
                            intent: (e.target.value || null) as Intent | null,
                          })
                        }
                      >
                        <option value="">Chưa rõ ý định</option>
                        {ALL_INTENTS.map((i) => (
                          <option key={i} value={i}>
                            {INTENT_LABELS[i]}
                          </option>
                        ))}
                      </select>

                      {kind !== "irrelevant" && (
                        <button
                          type="button"
                          className={`${secondaryBtn} inline-flex h-8 items-center whitespace-nowrap py-0 text-xs`}
                          disabled={savingId === page.id}
                          title="Đánh dấu trang này không liên quan"
                          onClick={() =>
                            void updateClassification(page.id, {
                              kind: "irrelevant",
                            })
                          }
                        >
                          Không liên quan
                        </button>
                      )}

                      {edited && (
                        <button
                          type="button"
                          className={`${secondaryBtn} inline-flex h-8 items-center whitespace-nowrap py-0 text-xs`}
                          disabled={savingId === page.id}
                          onClick={() =>
                            void updateClassification(page.id, { reset: true })
                          }
                        >
                          Về bản AI
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Row 3: Reason + collapsible headings */}
                <div className="mt-2 border-t border-line/50 pt-2 pl-8 text-xs">
                  {cls?.kind.aiReason && (
                    <p className="text-muted">
                      <strong className="text-text">Lý do:</strong>{" "}
                      {cls.kind.aiReason}
                    </p>
                  )}

                  {page?.crawlError ? (
                    <p className="mt-1 text-red-600">
                      Crawl lỗi: {page.crawlError}
                    </p>
                  ) : page?.fetchedAt ? (
                    <details className="mt-1 text-muted">
                      <summary className="cursor-pointer font-medium text-text">
                        Xem {pageHeadings.length} heading đã trích xuất
                      </summary>
                      <ul className="mt-1.5 space-y-1 pl-4">
                        {pageHeadings.slice(0, 20).map((h) => (
                          <li key={h.id}>
                            <span className="mr-1.5 font-semibold uppercase text-accent">
                              {h.tag}
                            </span>
                            {h.text}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ) : (
                    <p className="mt-1 text-muted">
                      Chưa crawl nội dung trang này.
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
}

function CandidatesTab({
  workspace,
  candidates,
  domainFilter,
  onDomainFilterChange,
  loading,
  error,
  retry,
  busy,
  onReviewStarted,
  onOpenOutline,
  onUpdated,
  onError,
  onNotice,
}: {
  workspace: CompetitorWorkspace;
  candidates: KeywordCandidateDto[];
  domainFilter: string;
  onDomainFilterChange: (domain: string) => void;
  loading: boolean;
  error: string | null;
  retry: () => void;
  busy: boolean;
  onReviewStarted: (jobId: string) => void;
  onOpenOutline: () => void;
  onUpdated: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [subView, setSubView] = useState<"targets" | "semantic">("targets");
  const [onlyLongTail, setOnlyLongTail] = useState(false);
  const [gapFilter, setGapFilter] = useState<
    "all" | "missing_multi" | "missing" | "partial" | "covered" | "unique"
  >("all");
  const [filterDecision, setFilterDecision] = useState<
    CandidateDecision | "all"
  >("all");
  const [filterLabel, setFilterLabel] = useState<
    RecommendationLabel | "unreviewed" | "all"
  >("all");
  const [onlyNeedsReview, setOnlyNeedsReview] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [estimate, setEstimate] = useState<ReviewEstimate | null>(null);
  const [loadingEstimate, setLoadingEstimate] = useState(false);
  const [startingReview, setStartingReview] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [saving, setSaving] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState("");
  const [importSource, setImportSource] = useState("Keyword Planner");
  const [importing, setImporting] = useState(false);

  const availableDomains = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of candidates) {
      const doms = new Set(
        c.evidence
          .map((e) => e.domain?.toLowerCase().replace(/^www\./, ""))
          .filter(Boolean) as string[],
      );
      for (const d of doms) counts.set(d, (counts.get(d) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [candidates]);

  const gapCounts = useMemo(() => {
    const out = {
      missingMulti: 0,
      missing: 0,
      partial: 0,
      covered: 0,
      unique: 0,
      hasCoverage: false,
    };
    for (const c of candidates) {
      const domCount = new Set(
        c.evidence
          .map((e) => e.domain?.toLowerCase().replace(/^www\./, ""))
          .filter(Boolean),
      ).size;
      if (domCount === 1) out.unique += 1;
      if (c.hupunaCoverage) {
        out.hasCoverage = true;
        const st =
          c.hupunaCoverage.status ??
          (c.hupunaCoverage.covered ? "covered" : "missing");
        if (st === "covered") out.covered += 1;
        else if (st === "partial") out.partial += 1;
        else {
          out.missing += 1;
          if (domCount >= 2) out.missingMulti += 1;
        }
      }
    }
    return out;
  }, [candidates]);

  // Xóa chọn khi đổi bộ lọc để thao tác hàng loạt chỉ tác động tập đang hiện.
  const selectionFilterKey = `${filterDecision}|${filterLabel}|${onlyNeedsReview}|${onlyLongTail}|${gapFilter}|${domainFilter}|${showAll}`;
  const [lastSelectionFilterKey, setLastSelectionFilterKey] =
    useState(selectionFilterKey);
  if (lastSelectionFilterKey !== selectionFilterKey) {
    setLastSelectionFilterKey(selectionFilterKey);
    setSelectedIds([]);
  }

  async function submitManualImport() {
    const parsed = parseManualKeywordLines(importText);
    if (parsed.length === 0) {
      onError("Nhập ít nhất 1 từ khóa (mỗi dòng 1 từ khóa).");
      return;
    }
    setImporting(true);
    try {
      const res = await callBe(
        AddManualCandidatesResultSchema,
        `competitors/runs/${workspace.run.id}/candidates/manual`,
        jsonBody("POST", {
          keywords: parsed.slice(0, 100),
          sourceNote: importSource.trim() || undefined,
        }),
      );
      setImportText("");
      setShowImport(false);
      onNotice(
        `Đã thêm ${res.added} từ khóa mới, gộp ${res.merged} từ trùng${res.skipped > 0 ? `, bỏ qua ${res.skipped}` : ""}. Bấm "Đánh giá bằng nhiều AI" để chấm chung.`,
      );
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setImporting(false);
    }
  }

  const recommendedIds = useMemo(
    () =>
      candidates
        .filter(
          (c) =>
            c.consensus?.label === "nen_viet" &&
            effective(c.decision) !== "approved",
        )
        .map((c) => c.id),
    [candidates],
  );

  const filteredAll = useMemo(
    () =>
      candidates.filter((c) => {
        if (onlyLongTail && !isLongTailKeyword(effective(c.keyword)))
          return false;
        if (gapFilter !== "all") {
          const domCount = new Set(
            c.evidence
              .map((e) => e.domain?.toLowerCase().replace(/^www\./, ""))
              .filter(Boolean),
          ).size;
          const covStatus = c.hupunaCoverage
            ? (c.hupunaCoverage.status ??
              (c.hupunaCoverage.covered ? "covered" : "missing"))
            : null;
          if (gapFilter === "missing_multi") {
            if (covStatus !== "missing" || domCount < 2) return false;
          } else if (gapFilter === "missing") {
            if (covStatus !== "missing") return false;
          } else if (gapFilter === "partial") {
            if (covStatus !== "partial") return false;
          } else if (gapFilter === "covered") {
            if (covStatus !== "covered") return false;
          } else if (gapFilter === "unique") {
            if (domCount !== 1) return false;
          }
        }
        if (domainFilter !== "all") {
          const target = domainFilter.toLowerCase().replace(/^www\./, "");
          const hasDom = c.evidence.some(
            (e) => e.domain?.toLowerCase().replace(/^www\./, "") === target,
          );
          if (!hasDom) return false;
        }
        if (filterDecision !== "all" && effective(c.decision) !== filterDecision)
          return false;
        if (filterLabel === "unreviewed" && c.consensus !== null) return false;
        if (
          filterLabel !== "all" &&
          filterLabel !== "unreviewed" &&
          c.consensus?.label !== filterLabel
        )
          return false;
        if (onlyNeedsReview && !(c.consensus?.needsReview ?? false))
          return false;
        if (
          !showAll &&
          domainFilter === "all" &&
          gapFilter === "all" &&
          filterLabel === "all" &&
          filterDecision === "all" &&
          !onlyNeedsReview &&
          c.consensus?.label === "loai"
        )
          return false;
        return true;
      }),
    [
      candidates,
      filterDecision,
      filterLabel,
      onlyNeedsReview,
      onlyLongTail,
      gapFilter,
      domainFilter,
      showAll,
    ],
  );

  const SHORTLIST_CAP = 25;
  const visible = useMemo(
    () => (showAll ? filteredAll : filteredAll.slice(0, SHORTLIST_CAP)),
    [filteredAll, showAll],
  );
  const cappedCount = filteredAll.length - visible.length;

  async function loadEstimate() {
    setLoadingEstimate(true);
    try {
      const est = await callBe(
        ReviewEstimateSchema,
        `competitors/runs/${workspace.run.id}/review-estimate`,
      );
      setEstimate(est);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setLoadingEstimate(false);
    }
  }

  async function confirmAndStartReview() {
    setStartingReview(true);
    try {
      const res = await callBe(
        ReviewStartedSchema,
        `competitors/runs/${workspace.run.id}/reviews`,
        jsonBody("POST", { confirmCost: true }),
      );
      setEstimate(null);
      onReviewStarted(res.jobId);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setStartingReview(false);
    }
  }

  async function patchCandidate(
    id: number,
    patch: {
      keyword?: string;
      intent?: Intent | null;
      contentType?: ContentType | null;
      decision?: CandidateDecision;
      reset?: boolean;
    },
  ) {
    setSaving(true);
    try {
      await callBe(anything, `competitors/candidates/${id}`, jsonBody("PATCH", patch));
      setEditingId(null);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  async function applyBulk(decision: CandidateDecision) {
    if (selectedIds.length === 0) return;
    setSaving(true);
    try {
      await callBe(
        anything,
        `competitors/runs/${workspace.run.id}/candidates/bulk-decision`,
        jsonBody("POST", { ids: selectedIds, decision }),
      );
      onNotice(
        `Đã cập nhật ${selectedIds.length} từ khóa sang trạng thái "${DECISION_LABELS[decision]}".`,
      );
      setSelectedIds([]);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSaving(false);
    }
  }

  const allVisibleSelected =
    visible.length > 0 && visible.every((c) => selectedIds.includes(c.id));

  function toggleAllVisible() {
    setSelectedIds(allVisibleSelected ? [] : visible.map((c) => c.id));
  }

  const longTailCount = useMemo(
    () =>
      candidates.filter((c) => isLongTailKeyword(effective(c.keyword))).length,
    [candidates],
  );
  const semanticSelectedCount = useMemo(
    () =>
      (workspace.semanticKeywords?.items ?? []).filter((i) => i.selected)
        .length,
    [workspace.semanticKeywords],
  );

  return (
    <div className="flex flex-col gap-4">
      {/* Sub-view switch: Target & Long-tail vs LSI & Semantic */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface p-2">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubView("targets")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subView === "targets"
                ? "bg-accent text-white"
                : "text-text hover:bg-raised"
            }`}
          >
            Từ khóa mục tiêu &amp; Long-tail ({candidates.length} ·{" "}
            {longTailCount} long-tail)
          </button>
          <button
            type="button"
            onClick={() => setSubView("semantic")}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              subView === "semantic"
                ? "bg-accent text-white"
                : "text-text hover:bg-raised"
            }`}
          >
            Từ khóa ngữ nghĩa: LSI &amp; Semantic ({semanticSelectedCount} đã
            chọn)
          </button>
        </div>
      </div>

      {subView === "semantic" ? (
        <SemanticKeywordsPanel
          runId={workspace.run.id}
          initialPack={workspace.semanticKeywords ?? null}
          onUpdated={onUpdated}
          onError={onError}
          onNotice={onNotice}
        />
      ) : (
        <>
      {/* Multi-AI Review Action Bar & Cost Warning */}
      <section className="rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 lg:flex-nowrap">
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-text">
              Đánh giá từ khóa bằng nhiều AI độc lập
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Mỗi provider AI được cấu hình sẽ đánh giá độc lập theo lô dựa trên
              catalog Hupuna và bằng chứng nguồn, sau đó hệ thống tính đồng
              thuận.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              className={`${secondaryBtn} h-9 whitespace-nowrap`}
              disabled={busy}
              onClick={() => setShowImport((v) => !v)}
            >
              {showImport ? "Đóng khung nhập" : "+ Thêm từ khóa ngoài"}
            </button>
            <button
              type="button"
              className={`${primaryBtn} h-9 whitespace-nowrap`}
              disabled={busy || loadingEstimate || candidates.length === 0}
              onClick={() => void loadEstimate()}
            >
              {loadingEstimate && <span className="spinner" aria-hidden="true" />}
              {loadingEstimate
                ? "Đang tính ước lượng..."
                : "Đánh giá bằng nhiều AI"}
            </button>
          </div>
        </div>

        {showImport && (
          <div className="mt-4 rounded-lg border border-accent/30 bg-accent/10 p-4">
            <p className="text-sm font-medium text-text">
              Bổ sung từ khóa tìm ngoài để AI đánh giá chung
            </p>
            <p className="mt-1 text-xs text-muted">
              Dán mỗi dòng 1 từ khóa (có thể kèm lượt tìm dạng{" "}
              <code>màng pe quấn tay, 1200</code>). Từ khóa tự thêm sẽ được ưu
              tiên đưa vào vòng chấm đa AI.
            </p>
            <div className="mt-3 flex flex-col gap-2.5">
              <textarea
                rows={4}
                className={`${fieldCls} w-full`}
                value={importText}
                onChange={(e) => setImportText(e.target.value)}
                placeholder={
                  "màng pe quấn tay giá sỉ\nmàng pe bọc đồ chuyển nhà, 880\nmàng pe quấn pallet công nghiệp"
                }
              />
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${fieldCls} min-w-[200px] flex-1`}
                  value={importSource}
                  onChange={(e) => setImportSource(e.target.value)}
                  placeholder="Ghi chú nguồn (ví dụ: Keyword Planner, Sale/Zalo)"
                />
                <button
                  type="button"
                  className={primaryBtn}
                  disabled={importing || !importText.trim()}
                  onClick={() => void submitManualImport()}
                >
                  {importing ? "Đang thêm..." : "Thêm vào danh sách ứng viên"}
                </button>
              </div>
            </div>
          </div>
        )}

        {estimate && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            <p className="font-medium">Xác nhận chi phí trước khi chạy AI</p>
            <p className="mt-1">{estimate.warning}</p>
            <p className="mt-1 text-xs text-amber-800">
              Provider khả dụng:{" "}
              {estimate.providers.length > 0
                ? estimate.providers
                    .map((p) => `${p.name} (${p.model})`)
                    .join(", ")
                : "Không có"}
              {estimate.missingProviders.length > 0
                ? ` · Thiếu cấu hình: ${estimate.missingProviders.join(", ")}`
                : ""}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={primaryBtn}
                disabled={
                  startingReview ||
                  estimate.providers.length === 0 ||
                  estimate.candidateCount === 0
                }
                onClick={() => void confirmAndStartReview()}
              >
                {startingReview && <span className="spinner" aria-hidden="true" />}
                {startingReview
                  ? "Đang khởi chạy..."
                  : `Xác nhận chạy (${estimate.plannedCalls} lượt gọi AI)`}
              </button>
              <button
                type="button"
                className={secondaryBtn}
                onClick={() => setEstimate(null)}
              >
                Hủy
              </button>
            </div>
          </div>
        )}

        {workspace.latestRound &&
          (workspace.latestRound.status === "partial" ||
            workspace.latestRound.status === "failed") && (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Vòng đánh giá #{workspace.latestRound.id}:{" "}
              <strong>
                {ROUND_STATUS_LABELS[workspace.latestRound.status]}
              </strong>
              {workspace.latestRound.error
                ? ` — ${workspace.latestRound.error}`
                : ""}
            </div>
          )}
      </section>

      {/* Filters & Bulk Actions */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-line bg-surface p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Lọc trạng thái duyệt"
            className={`${fieldCls} h-9 py-0 text-xs`}
            value={filterDecision}
            onChange={(e) =>
              setFilterDecision(e.target.value as CandidateDecision | "all")
            }
          >
            <option value="all">Mọi trạng thái ({candidates.length})</option>
            <option value="pending">Chờ duyệt</option>
            <option value="approved">Đã duyệt</option>
            <option value="rejected">Đã loại</option>
          </select>

          <select
            aria-label="Lọc nhãn đề xuất"
            className={`${fieldCls} h-9 py-0 text-xs`}
            value={filterLabel}
            onChange={(e) =>
              setFilterLabel(
                e.target.value as RecommendationLabel | "unreviewed" | "all",
              )
            }
          >
            <option value="all">Mọi nhãn AI</option>
            <option value="nen_viet">Nên viết</option>
            <option value="can_nhac">Cân nhắc</option>
            <option value="loai">Loại</option>
            <option value="unreviewed">Chưa đánh giá AI</option>
          </select>

          {availableDomains.length > 0 && (
            <select
              aria-label="Lọc theo website đối thủ"
              className={`${fieldCls} h-9 py-0 text-xs`}
              value={domainFilter}
              onChange={(e) => onDomainFilterChange(e.target.value)}
            >
              <option value="all">
                Mọi đối thủ ({availableDomains.length})
              </option>
              {availableDomains.map(([dom, cnt]) => (
                <option key={dom} value={dom}>
                  {dom} ({cnt})
                </option>
              ))}
            </select>
          )}

          {(gapCounts.hasCoverage || gapCounts.unique > 0) && (
            <select
              className={`${fieldCls} h-9 py-0 text-xs`}
              value={gapFilter}
              onChange={(e) =>
                setGapFilter(
                  e.target.value as
                    | "all"
                    | "missing_multi"
                    | "missing"
                    | "partial"
                    | "covered"
                    | "unique",
                )
              }
              aria-label="Lọc theo mức độ phủ Content Gap"
            >
              <option value="all">Mọi nhóm Gap</option>
              {gapCounts.missingMulti > 0 && (
                <option value="missing_multi">
                  Thiếu – ưu tiên (≥2 ĐT) ({gapCounts.missingMulti})
                </option>
              )}
              {gapCounts.missing > 0 && (
                <option value="missing">
                  Hupuna chưa có ({gapCounts.missing})
                </option>
              )}
              {gapCounts.partial > 0 && (
                <option value="partial">
                  Cập nhật bài cũ ({gapCounts.partial})
                </option>
              )}
              {gapCounts.covered > 0 && (
                <option value="covered">
                  Hupuna đã có ({gapCounts.covered})
                </option>
              )}
              {gapCounts.unique > 0 && (
                <option value="unique">
                  Ngách 1 đối thủ ({gapCounts.unique})
                </option>
              )}
            </select>
          )}

          <label className="ml-1 flex items-center gap-1.5 whitespace-nowrap text-xs text-text">
            <input
              type="checkbox"
              checked={onlyNeedsReview}
              onChange={(e) => setOnlyNeedsReview(e.target.checked)}
            />
            Cần duyệt
          </label>

          <label className="flex items-center gap-1.5 whitespace-nowrap text-xs text-text">
            <input
              type="checkbox"
              checked={onlyLongTail}
              onChange={(e) => setOnlyLongTail(e.target.checked)}
            />
            Long-tail ({longTailCount})
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {workspace.referenceOutline && (
              <button
                type="button"
                className={`${secondaryBtn} h-8 px-3 py-0 text-xs`}
                onClick={onOpenOutline}
              >
                Xem dàn ý tham khảo (
                {workspace.referenceOutline.outline.sections.length} mục)
              </button>
            )}
            {recommendedIds.length > 0 && (
              <button
                type="button"
                className="inline-flex h-8 items-center rounded-lg border border-emerald-300 bg-emerald-50 px-3 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                disabled={saving}
                onClick={async () => {
                  setSaving(true);
                  try {
                    await callBe(
                      anything,
                      `competitors/runs/${workspace.run.id}/candidates/bulk-decision`,
                      jsonBody("POST", {
                        ids: recommendedIds,
                        decision: "approved",
                      }),
                    );
                    onNotice(
                      `Đã duyệt nhanh ${recommendedIds.length} từ khóa được AI đánh giá "Nên viết".`,
                    );
                    onUpdated();
                  } catch (cause) {
                    onError(errorMessage(cause));
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                Duyệt nhanh “Nên viết” ({recommendedIds.length})
              </button>
            )}
          </div>

          <div className="ml-auto flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted">
              Đã chọn:{" "}
              <strong className="font-semibold text-text">
                {selectedIds.length}
              </strong>
            </span>
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="text-xs font-medium text-muted hover:text-text hover:underline"
                onClick={() => setSelectedIds([])}
              >
                Bỏ chọn
              </button>
            )}
            <button
              type="button"
              className={`${primaryBtn} h-8 px-3 py-0 text-xs`}
              disabled={saving || selectedIds.length === 0}
              onClick={() => void applyBulk("approved")}
            >
              Duyệt đã chọn
            </button>
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-lg border border-rose-200 bg-surface px-3 text-xs font-medium text-rose-700 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:border-line disabled:text-muted disabled:opacity-50"
              disabled={saving || selectedIds.length === 0}
              onClick={() => void applyBulk("rejected")}
            >
              Loại đã chọn
            </button>
          </div>
        </div>
      </div>

      {cappedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-raised px-4 py-2 text-xs text-text">
          <span>
            Đang rút gọn còn top {visible.length}/{filteredAll.length} từ khóa
            khớp bộ lọc (ẩn {cappedCount} từ khóa điểm thấp). Tổng cộng{" "}
            {candidates.length} từ khóa.
          </span>
          <button
            type="button"
            className="font-medium text-accent hover:underline"
            onClick={() => setShowAll(true)}
          >
            Hiện toàn bộ {candidates.length} từ khóa
          </button>
        </div>
      )}
      {showAll && filteredAll.length > SHORTLIST_CAP && (
        <div className="flex justify-end">
          <button
            type="button"
            className="text-xs font-medium text-accent hover:underline"
            onClick={() => setShowAll(false)}
          >
            Thu gọn về top {SHORTLIST_CAP} từ khóa nổi bật
          </button>
        </div>
      )}

      {error ? (
        <ErrorBanner message={error} retry={retry} />
      ) : loading ? (
        <div className="rounded-xl border border-line bg-surface p-8">
          <div
            role="status"
            aria-label="Đang tải danh sách từ khóa ứng viên"
            className="flex flex-col gap-2"
          >
            <div className="skeleton h-4 w-48" />
            <div className="skeleton h-4 w-72" />
            <div className="skeleton h-4 w-60" />
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-8 text-center text-sm text-muted">
          Chưa có từ khóa ứng viên nào khớp bộ lọc.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface shadow-xs">
          <table className="w-full min-w-[980px] border-collapse text-left text-sm">
            <thead className="bg-raised text-xs text-muted">
              <tr>
                <th className="w-10 px-3 py-3">
                  <label className="check-hit">
                    <input
                      type="checkbox"
                      aria-label="Chọn tất cả"
                      checked={allVisibleSelected}
                      onChange={toggleAllVisible}
                    />
                  </label>
                </th>
                <th className="px-3 py-3 font-medium">Từ khóa</th>
                <th className="px-3 py-3 font-medium">Ý định &amp; Loại ND</th>
                <th className="px-3 py-3 font-medium">Điểm &amp; Đồng thuận</th>
                <th className="px-3 py-3 font-medium">Bằng chứng &amp; Số liệu</th>
                <th className="px-3 py-3 font-medium">Quyết định</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((c) => {
                const kw = effective(c.keyword);
                const intent = effective(c.intent);
                const ctype = effective(c.contentType);
                const dec = effective(c.decision);
                const edited =
                  isEdited(c.keyword) ||
                  isEdited(c.intent) ||
                  isEdited(c.contentType);
                const vol = c.metrics.find((m) => m.name === "search_volume");
                const rank = c.metrics.find((m) => m.name === "rank_group");

                return (
                  <tr
                    key={c.id}
                    className="border-t border-line align-top hover:bg-raised"
                  >
                    <td className="px-3 py-3">
                      <label className="check-hit">
                        <input
                          type="checkbox"
                          aria-label={`Chọn ${kw}`}
                          checked={selectedIds.includes(c.id)}
                          onChange={(e) =>
                            setSelectedIds((ids) =>
                              e.target.checked
                                ? [...ids, c.id]
                                : ids.filter((x) => x !== c.id),
                            )
                          }
                        />
                      </label>
                    </td>

                    <td className="max-w-xs px-3 py-3">
                      {editingId === c.id ? (
                        <div className="flex gap-1.5">
                          <input
                            className={`${fieldCls} min-w-0 flex-1 py-1 text-xs`}
                            value={editText}
                            onChange={(e) => setEditText(e.target.value)}
                          />
                          <button
                            type="button"
                            className="min-h-8 rounded bg-accent px-2 py-1 text-xs text-white"
                            disabled={saving || !editText.trim()}
                            onClick={() =>
                              void patchCandidate(c.id, {
                                keyword: editText.trim(),
                              })
                            }
                          >
                            Lưu
                          </button>
                          <button
                            type="button"
                            className="min-h-8 rounded border border-line px-2 py-1 text-xs"
                            onClick={() => setEditingId(null)}
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-medium text-text">
                              {kw}
                            </span>
                            {isLongTailKeyword(kw) && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-xs font-semibold text-indigo-700">
                                Long-tail
                              </span>
                            )}
                            {(() => {
                              const uniqueDoms = new Set(
                                c.evidence
                                  .map((e) =>
                                    e.domain?.toLowerCase().replace(/^www\./, ""),
                                  )
                                  .filter(Boolean),
                              ).size;
                              const totalDoms = workspace.domains?.length ?? 0;
                              if (uniqueDoms === 0) return null;
                              return (
                                <span
                                  className={`rounded px-1.5 py-0.5 text-xs font-semibold ${
                                    uniqueDoms >= 2
                                      ? "bg-sky-50 text-sky-800"
                                      : "bg-raised text-muted"
                                  }`}
                                  title="Số website đối thủ có bài/mục viết về từ khóa này"
                                >
                                  {totalDoms > 0
                                    ? `${uniqueDoms}/${totalDoms} đối thủ`
                                    : `${uniqueDoms} đối thủ`}
                                </span>
                              );
                            })()}
                            {c.hupunaCoverage &&
                              (() => {
                                const covStatus =
                                  c.hupunaCoverage.status ??
                                  (c.hupunaCoverage.covered
                                    ? "covered"
                                    : "missing");
                                const scoreNote =
                                  typeof c.hupunaCoverage.matchScore ===
                                    "number" && c.hupunaCoverage.matchScore > 0
                                    ? ` (${c.hupunaCoverage.matchScore}%)`
                                    : "";
                                if (covStatus === "covered") {
                                  return c.hupunaCoverage.matchedUrl ? (
                                    <a
                                      href={c.hupunaCoverage.matchedUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      title={`Đã có bài: ${c.hupunaCoverage.matchedTitle ?? ""}${scoreNote}`}
                                      className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800 hover:underline"
                                    >
                                      Hupuna đã có ↗
                                    </a>
                                  ) : (
                                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                                      Hupuna đã có
                                    </span>
                                  );
                                }
                                if (covStatus === "partial") {
                                  return c.hupunaCoverage.matchedUrl ? (
                                    <a
                                      href={c.hupunaCoverage.matchedUrl}
                                      target="_blank"
                                      rel="noreferrer"
                                      title={`Phủ một phần ở "${c.hupunaCoverage.matchedTitle ?? ""}"${scoreNote} — nên cập nhật bài cũ hoặc mở rộng`}
                                      className="rounded bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-700 hover:underline"
                                    >
                                      Cập nhật bài cũ ↗
                                    </a>
                                  ) : (
                                    <span className="rounded bg-sky-50 px-1.5 py-0.5 text-xs font-medium text-sky-700">
                                      Phủ một phần
                                    </span>
                                  );
                                }
                                return (
                                  <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-xs font-semibold text-emerald-700">
                                    Cơ hội mới
                                  </span>
                                );
                              })()}
                            {edited && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                                đã sửa
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-2 text-xs">
                            <button
                              type="button"
                              className="text-accent hover:underline"
                              onClick={() => {
                                setEditingId(c.id);
                                setEditText(kw);
                              }}
                            >
                              Sửa từ
                            </button>
                            {edited && (
                              <button
                                type="button"
                                className="text-muted hover:underline disabled:opacity-50"
                                disabled={saving}
                                onClick={() =>
                                  void patchCandidate(c.id, { reset: true })
                                }
                              >
                                Quay về bản AI
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </td>

                    <td className="px-3 py-3 text-sm">
                      <div className="flex flex-col gap-1.5">
                        <select
                          aria-label={`Intent của ${kw}`}
                          className={`${fieldCls} py-1 text-xs`}
                          disabled={saving}
                          value={intent ?? ""}
                          onChange={(e) =>
                            void patchCandidate(c.id, {
                              intent: (e.target.value || null) as Intent | null,
                            })
                          }
                        >
                          <option value="">Chưa rõ ý định</option>
                          {ALL_INTENTS.map((i) => (
                            <option key={i} value={i}>
                              {INTENT_LABELS[i]}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`Loại nội dung của ${kw}`}
                          className={`${fieldCls} py-1 text-xs`}
                          disabled={saving}
                          value={ctype ?? ""}
                          onChange={(e) =>
                            void patchCandidate(c.id, {
                              contentType: (e.target.value ||
                                null) as ContentType | null,
                            })
                          }
                        >
                          <option value="">Chưa chọn loại nội dung</option>
                          {ALL_CONTENT_TYPES.map((ct) => (
                            <option key={ct} value={ct}>
                              {CONTENT_TYPE_LABELS[ct]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>

                    <td className="max-w-xs px-3 py-3 text-sm">
                      {!c.consensus ? (
                        <span className="text-muted">Chưa đánh giá AI</span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {c.consensus.label && (
                              <span
                                className={`rounded-full px-2 py-0.5 font-semibold ${
                                  c.consensus.label === "nen_viet"
                                    ? "bg-emerald-100 text-emerald-800"
                                    : c.consensus.label === "loai"
                                      ? "bg-red-100 text-red-700"
                                      : "bg-amber-100 text-amber-800"
                                }`}
                              >
                                {RECOMMENDATION_LABELS[c.consensus.label]}
                              </span>
                            )}
                            {c.consensus.score !== null && (
                              <span className="font-semibold text-text">
                                {c.consensus.score}/100
                              </span>
                            )}
                            <span className="rounded bg-raised px-1.5 py-0.5 text-text">
                              {CONSENSUS_LABELS[c.consensus.state]}
                            </span>
                            {c.consensus.needsReview && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                                Cần người duyệt
                              </span>
                            )}
                          </div>
                          {c.reviews.length > 0 && (
                            <details className="mt-1">
                              <summary className="cursor-pointer text-accent">
                                Chi tiết đánh giá của {c.reviews.length} AI
                              </summary>
                              <ul className="mt-1.5 space-y-1.5">
                                {c.reviews.map((r) => (
                                  <li
                                    key={r.id}
                                    className="rounded border border-line bg-raised p-2"
                                  >
                                    <p className="font-medium text-text">
                                      {r.provider} ({r.model}) ·{" "}
                                      {VERDICT_LABELS[r.verdict]}
                                    </p>
                                    <p className="mt-0.5 text-text">
                                      {r.reason}
                                    </p>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="max-w-xs px-3 py-3 text-sm">
                      {c.evidence.length === 0 ? (
                        <span className="text-amber-700">
                          Không có bằng chứng nguồn
                        </span>
                      ) : (
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap gap-1">
                            {[...new Set(c.evidence.map((e) => e.source))].map(
                              (src) => (
                                <span
                                  key={src}
                                  className="rounded bg-accent/10 px-1.5 py-0.5 text-xs text-accent"
                                >
                                  {SOURCE_LABELS[src]}
                                </span>
                              ),
                            )}
                          </div>
                          <details>
                            <summary className="cursor-pointer text-text">
                              {c.evidence.length} bằng chứng nguồn
                            </summary>
                            <ul className="mt-1 space-y-1">
                              {c.evidence.slice(0, 5).map((ev) => (
                                <li key={ev.id} className="text-text">
                                  <strong>[{ev.id}]</strong> {ev.text}
                                  {ev.url && (
                                    <>
                                      {" · "}
                                      <a
                                        href={ev.url}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-accent hover:underline"
                                      >
                                        {ev.domain || ev.url}
                                      </a>
                                    </>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </details>
                        </div>
                      )}

                      <div className="mt-1.5 text-xs text-muted">
                        {vol || rank ? (
                          <span>
                            {vol
                              ? `Lượt tìm: ${vol.value.toLocaleString("vi-VN")} (${vol.provider})`
                              : ""}
                            {vol && rank ? " · " : ""}
                            {rank ? `Hạng #${rank.value} (${rank.provider})` : ""}
                          </span>
                        ) : (
                          <span>Số liệu lượt tìm/hạng: chưa có dữ liệu</span>
                        )}
                      </div>
                    </td>

                    <td className="px-3 py-3 text-sm">
                      <div className="flex flex-col gap-1.5">
                        <span
                          className={`inline-block w-fit rounded-full px-2 py-0.5 font-medium ${
                            dec === "approved"
                              ? "bg-emerald-100 text-emerald-800"
                              : dec === "rejected"
                                ? "bg-red-100 text-red-700"
                                : "bg-raised text-text"
                          }`}
                        >
                          {DECISION_LABELS[dec]}
                        </span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            className="min-h-8 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            disabled={saving || dec === "approved"}
                            onClick={() =>
                              void patchCandidate(c.id, {
                                decision: "approved",
                              })
                            }
                          >
                            Duyệt
                          </button>
                          <button
                            type="button"
                            className="min-h-8 rounded border border-red-200 bg-red-50 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50"
                            disabled={saving || dec === "rejected"}
                            onClick={() =>
                              void patchCandidate(c.id, {
                                decision: "rejected",
                              })
                            }
                          >
                            Loại
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
        </>
      )}
    </div>
  );
}

function ReferenceOutlineTab({
  runId,
  outline,
  candidates,
  busy,
  onOutlineStarted,
  onUpdated,
  onGoApproved,
  onError,
  onNotice,
  onSendToWriting,
}: {
  runId: number;
  outline: ReferenceOutlineDto | null;
  candidates: KeywordCandidateDto[];
  busy: boolean;
  onOutlineStarted: (jobId: string) => void;
  onUpdated: () => void;
  onGoApproved: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onSendToWriting: (
    option: ReferenceOutlineOption,
    selectedTitle: string | null,
  ) => void;
}) {
  const [selectedOptionIdx, setSelectedOptionIdx] = useState(0);
  const [selectedTitleByOpt, setSelectedTitleByOpt] = useState<
    Record<string, number>
  >({});
  const [excludedSectionIds, setExcludedSectionIds] = useState<string[]>([]);
  const [generating, setGenerating] = useState(false);
  const [approving, setApproving] = useState(false);

  // Manual inline edit states
  const [savingEdit, setSavingEdit] = useState(false);
  const [editingSeoMeta, setEditingSeoMeta] = useState(false);
  const [draftTitles, setDraftTitles] = useState<string[]>([]);
  const [draftSlug, setDraftSlug] = useState("");
  const [draftMeta, setDraftMeta] = useState("");

  const [editingH1, setEditingH1] = useState(false);
  const [draftH1, setDraftH1] = useState("");
  const [draftSummary, setDraftSummary] = useState("");

  const [editingSectionId, setEditingSectionId] = useState<string | null>(null);
  const [draftSecTag, setDraftSecTag] = useState<"h2" | "h3">("h2");
  const [draftSecHeading, setDraftSecHeading] = useState("");
  const [draftSecReason, setDraftSecReason] = useState("");
  const [draftSecGroup, setDraftSecGroup] =
    useState<ReferenceOutlineGroup>("opportunity");

  const [addingSection, setAddingSection] = useState(false);
  const [newSecTag, setNewSecTag] = useState<"h2" | "h3">("h2");
  const [newSecHeading, setNewSecHeading] = useState("");
  const [newSecReason, setNewSecReason] = useState("");

  // Localized AI edit states
  const [aiEditTarget, setAiEditTarget] = useState<{
    target: AiEditReferenceOutlineTarget;
    sectionId?: string;
  } | null>(null);
  const [aiInstruction, setAiInstruction] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPreview, setAiPreview] =
    useState<AiEditReferenceOutlineResult | null>(null);

  const candidateById = useMemo(
    () => new Map(candidates.map((c) => [c.id, c])),
    [candidates],
  );

  const options = useMemo(
    () => (outline ? normalizeOutlineOptions(outline) : []),
    [outline],
  );
  const safeIdx =
    selectedOptionIdx < options.length ? selectedOptionIdx : 0;
  const activeOption = options[safeIdx] ?? null;

  const checkedSections = useMemo(() => {
    if (!activeOption) return [];
    const excluded = new Set(excludedSectionIds);
    return activeOption.sections.filter((s) => !excluded.has(s.id));
  }, [activeOption, excludedSectionIds]);

  const linkedCandidateIds = useMemo(
    () => [
      ...new Set(
        checkedSections
          .flatMap((s) => s.candidateIds)
          .filter((id) => candidateById.has(id)),
      ),
    ],
    [checkedSections, candidateById],
  );

  async function regenerate() {
    setGenerating(true);
    try {
      const job = await callBe(
        CreateJobResponseSchema,
        `competitors/runs/${runId}/reference-outline`,
        jsonBody("POST", {}),
      );
      setExcludedSectionIds([]);
      setSelectedOptionIdx(0);
      setSelectedTitleByOpt({});
      onOutlineStarted(job.jobId);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setGenerating(false);
    }
  }

  async function approveByOutline() {
    if (linkedCandidateIds.length === 0 || !activeOption) return;
    setApproving(true);
    try {
      await callBe(
        anything,
        `competitors/runs/${runId}/candidates/bulk-decision`,
        jsonBody("POST", { ids: linkedCandidateIds, decision: "approved" }),
      );
      onNotice(
        `Đã duyệt ${linkedCandidateIds.length} từ khóa theo phương án "${activeOption.angle}".`,
      );
      onUpdated();
      onGoApproved();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setApproving(false);
    }
  }

  async function saveOptionPatch(
    patch: {
      titleOptions?: string[];
      slug?: string;
      metaDescription?: string;
      suggestedH1?: string;
      summary?: string;
      sections?: ReferenceOutlineSection[];
    },
    successMsg: string,
  ) {
    if (!activeOption) return;
    setSavingEdit(true);
    try {
      await callBe(
        ReferenceOutlineDtoSchema,
        `competitors/runs/${runId}/reference-outline`,
        jsonBody("PATCH", { optionId: activeOption.id, ...patch }),
      );
      setEditingSeoMeta(false);
      setEditingH1(false);
      setEditingSectionId(null);
      setAddingSection(false);
      setAiEditTarget(null);
      setAiPreview(null);
      setAiInstruction("");
      onNotice(successMsg);
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setSavingEdit(false);
    }
  }

  async function runAiEdit() {
    if (!activeOption || !aiEditTarget) return;
    if (aiInstruction.trim().length < 3) {
      onError("Vui lòng nhập yêu cầu chỉnh sửa tối thiểu 3 ký tự.");
      return;
    }
    setAiLoading(true);
    try {
      const res = await callBe(
        AiEditReferenceOutlineResultSchema,
        `competitors/runs/${runId}/reference-outline/ai-edit`,
        jsonBody("POST", {
          optionId: activeOption.id,
          target: aiEditTarget.target,
          sectionId: aiEditTarget.sectionId,
          instruction: aiInstruction.trim(),
        }),
      );
      setAiPreview(res);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setAiLoading(false);
    }
  }

  function openAiEdit(
    target: AiEditReferenceOutlineTarget,
    sectionId?: string,
  ) {
    setEditingSeoMeta(false);
    setEditingH1(false);
    setEditingSectionId(null);
    setAiEditTarget({ target, sectionId });
    setAiInstruction("");
    setAiPreview(null);
  }

  async function moveSection(secIdx: number, dir: -1 | 1) {
    if (!activeOption) return;
    const nextIdx = secIdx + dir;
    if (nextIdx < 0 || nextIdx >= activeOption.sections.length) return;
    const next = [...activeOption.sections];
    const [moved] = next.splice(secIdx, 1);
    next.splice(nextIdx, 0, moved);
    await saveOptionPatch({ sections: next }, "Đã đổi vị trí mục dàn ý.");
  }

  async function deleteSection(secId: string) {
    if (!activeOption) return;
    const next = activeOption.sections.filter((s) => s.id !== secId);
    await saveOptionPatch({ sections: next }, "Đã xóa mục khỏi dàn ý.");
  }

  if (!outline || !activeOption) {
    return (
      <div className="rounded-xl border border-dashed border-line bg-surface px-6 py-10 text-center">
        <p className="text-base font-medium text-text">
          Chưa có dàn ý tham khảo cho lượt chạy này
        </p>
        <p className="mt-2 text-sm text-muted">
          Dàn ý tham khảo sẽ được tự động tổng hợp (2–3 phương án kiểu trang kèm
          3 phương án Title mỗi trang) ngay sau khi chạy “Đánh giá bằng nhiều
          AI”.
        </p>
        <button
          type="button"
          className={`${primaryBtn} mt-4`}
          disabled={generating || busy || candidates.length === 0}
          onClick={() => void regenerate()}
        >
          {(generating || busy) && <span className="spinner" aria-hidden="true" />}
          {generating || busy
            ? "Đang tổng hợp dàn ý..."
            : "Tạo dàn ý tham khảo ngay"}
        </button>
      </div>
    );
  }

  const activeTitleIdx = selectedTitleByOpt[activeOption.id] ?? 0;
  const activeTitle =
    activeOption.titleOptions[activeTitleIdx] ??
    activeOption.titleOptions[0] ??
    activeOption.suggestedH1;

  return (
    <div className="flex flex-col gap-4">
      {/* Multi-page option switcher */}
      <section className="rounded-xl border border-line bg-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-text">
              Chọn hướng triển khai trang ({options.length} phương án)
            </h2>
          </div>
          <button
            type="button"
            className={secondaryBtn}
            disabled={generating || busy}
            onClick={() => void regenerate()}
          >
            {(generating || busy) && <span className="spinner" aria-hidden="true" />}
            {generating || busy ? "Đang tạo lại..." : "Tạo lại phương án dàn ý"}
          </button>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          {options.map((opt, idx) => {
            const active = idx === safeIdx;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedOptionIdx(idx)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  active
                    ? "border-accent bg-accent/10 ring-1 ring-accent"
                    : "border-line bg-surface hover:border-accent/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-semibold text-accent">
                    {CONTENT_TYPE_LABELS[opt.contentType]}
                  </span>
                  <span className="text-xs text-muted">
                    {opt.sections.length} mục
                  </span>
                </div>
                <p className="mt-2 text-sm font-semibold text-text">
                  {idx + 1}. {opt.angle}
                </p>
                <p className="mt-1 text-xs text-muted">
                  Đối tượng: {opt.targetAudience}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Block 1: Google SEO Metadata (Rank Math: Title SEO, Slug, Meta Description + SERP Preview) */}
      <section className="rounded-xl border border-[#dfe8fb] bg-white p-5">
        {/* Top meta & primary outline actions on 1 clean horizontal row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#eceef5] pb-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs">
            <span className="shrink-0 rounded-full bg-accent/10 px-2.5 py-0.5 font-semibold text-accent">
              {CONTENT_TYPE_LABELS[activeOption.contentType]}
            </span>
            <span className="text-muted">
              Đối tượng: {activeOption.targetAudience} · Model: {outline.model}
            </span>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex h-8 items-center rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-700"
              onClick={() => onSendToWriting(activeOption, activeTitle)}
            >
              Chuyển sang Viết bài →
            </button>
            <button
              type="button"
              className={`${primaryBtn} h-8 py-0 text-xs`}
              disabled={approving || linkedCandidateIds.length === 0}
              onClick={() => void approveByOutline()}
            >
              {approving
                ? "Đang duyệt..."
                : `Chốt & duyệt ${linkedCandidateIds.length} từ khóa`}
            </button>
          </div>
        </div>

        {/* Section 1 heading + edit actions cleanly aligned horizontally */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold text-[#0f1b3d]">
              1. Cấu hình SEO trên Google (Rank Math)
            </h3>
            <p className="mt-0.5 text-xs text-[#5b6c93]">
              Title SEO, Slug và Meta description là phần hiển thị ngoài kết quả tìm kiếm Google (tách biệt với thẻ H1 bên trong bài viết).
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs font-medium text-[#1a2850] hover:bg-[#f1f6ff]"
              onClick={() => {
                setAiEditTarget(null);
                setAiPreview(null);
                setDraftTitles([...activeOption.titleOptions]);
                setDraftSlug(activeOption.slug ?? "");
                setDraftMeta(activeOption.metaDescription ?? "");
                setEditingSeoMeta((v) => !v);
              }}
            >
              {editingSeoMeta ? "Đóng sửa SEO" : "Sửa tay SEO"}
            </button>
            <button
              type="button"
              className="rounded-lg border border-[#b9d0ff] bg-[#eaf1ff] px-3 py-1.5 text-xs font-medium text-[#1f6bff] hover:bg-[#d6e3ff]"
              onClick={() => openAiEdit("seo_meta")}
            >
              AI sửa SEO
            </button>
          </div>
        </div>

        {/* Inline manual edit for Google SEO (Title / Slug / Meta) */}
        {editingSeoMeta && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-4">
            <p className="text-xs font-semibold text-[#1a2850]">
              Chỉnh sửa trực tiếp Title SEO, Slug &amp; Meta description
            </p>
            <div className="flex flex-col gap-2">
              {draftTitles.map((t, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-14 shrink-0 text-xs text-[#5b6c93]">
                    Title {idx + 1}
                  </span>
                  <input
                    type="text"
                    value={t}
                    onChange={(e) =>
                      setDraftTitles((prev) =>
                        prev.map((x, i) => (i === idx ? e.target.value : x)),
                      )
                    }
                    className="flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
                  />
                  <span className="w-16 shrink-0 text-right text-xs text-[#5b6c93]">
                    {t.length} ký tự
                  </span>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-[#43547d]">
                  Slug (≤ 60 ký tự · {draftSlug.length} ký tự)
                </label>
                <input
                  type="text"
                  value={draftSlug}
                  onChange={(e) => setDraftSlug(e.target.value)}
                  className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[#43547d]">
                  Meta description (120–160 ký tự · {draftMeta.length} ký tự)
                </label>
                <textarea
                  rows={2}
                  value={draftMeta}
                  onChange={(e) => setDraftMeta(e.target.value)}
                  className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs text-[#43547d]"
                onClick={() => setEditingSeoMeta(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingEdit}
                className={primaryBtn}
                onClick={() =>
                  void saveOptionPatch(
                    {
                      titleOptions: draftTitles
                        .map((t) => t.trim())
                        .filter(Boolean),
                      slug: draftSlug.trim() || undefined,
                      metaDescription: draftMeta.trim() || undefined,
                    },
                    "Đã lưu cấu hình SEO & kiểm tra lại Rule.",
                  )
                }
              >
                {savingEdit ? "Đang lưu..." : "Lưu & kiểm tra Rule"}
              </button>
            </div>
          </div>
        )}

        {/* AI edit panel for Google SEO */}
        {aiEditTarget?.target === "seo_meta" && (
          <div className="mt-4 flex flex-col gap-3 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-4">
            <p className="text-xs font-semibold text-[#1f6bff]">
              Nhờ AI viết lại Title SEO, Slug &amp; Meta description theo ý bạn
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                placeholder="VD: Nhấn mạnh giao nhanh tại Hà Nội, viết tự nhiên hơn..."
                className="flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={aiLoading}
                className={primaryBtn}
                onClick={() => void runAiEdit()}
              >
                {aiLoading && <span className="spinner" aria-hidden="true" />}
                {aiLoading ? "AI đang sửa..." : "Gửi AI sửa"}
              </button>
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs text-[#43547d]"
                onClick={() => {
                  setAiEditTarget(null);
                  setAiPreview(null);
                }}
              >
                Hủy
              </button>
            </div>
            {aiPreview?.target === "seo_meta" && (
              <div className="rounded-lg border border-[#dbe0f5] bg-white p-3.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0f1b3d]">
                    Đề xuất mới từ AI: {aiPreview.note}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      aiPreview.ruleReport.passed
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {aiPreview.ruleReport.passed
                      ? "Đạt rule"
                      : `${aiPreview.ruleReport.findings.length} lưu ý rule`}
                  </span>
                </div>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[#1a2850]">
                  {aiPreview.proposedOption.titleOptions.map((t, i) => (
                    <li key={i}>
                      {t} <span className="text-[#5b6c93]">({t.length} ký tự)</span>
                    </li>
                  ))}
                </ul>
                {aiPreview.proposedOption.slug && (
                  <p className="mt-2 font-mono text-[#243459]">
                    Slug: /{aiPreview.proposedOption.slug}
                  </p>
                )}
                {aiPreview.proposedOption.metaDescription && (
                  <p className="mt-1 text-[#243459]">
                    Meta: {aiPreview.proposedOption.metaDescription} (
                    {aiPreview.proposedOption.metaDescription.length} ký tự)
                  </p>
                )}
                <div className="mt-3 flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs text-[#43547d]"
                    onClick={() => setAiPreview(null)}
                  >
                    Bỏ qua
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit}
                    className={primaryBtn}
                    onClick={() =>
                      void saveOptionPatch(
                        {
                          titleOptions: aiPreview.proposedOption.titleOptions,
                          slug: aiPreview.proposedOption.slug,
                          metaDescription:
                            aiPreview.proposedOption.metaDescription,
                        },
                        "Đã áp dụng đề xuất SEO từ AI & kiểm tra lại Rule.",
                      )
                    }
                  >
                    {savingEdit ? "Đang lưu..." : "Áp dụng & Lưu"}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Google SERP Preview */}
        <div className="mt-4 rounded-lg border border-[#dfe3ee] bg-white p-4 shadow-xs">
          <p className="text-xs font-medium uppercase tracking-wide text-[#5b6c93]">
            Xem trước hiển thị trên Google
          </p>
          <p className="mt-1.5 truncate text-xs text-[#202124]">
            https://hupuna.com
            <span className="text-[#5f6368]">
              /{activeOption.slug ?? "duong-dan-bai-viet"}
            </span>
          </p>
          <p className="mt-0.5 text-base font-medium leading-snug text-[#1a0dab]">
            {activeTitle || activeOption.suggestedH1}
          </p>
          <p className="mt-1 text-xs leading-5 text-[#4d5156]">
            {activeOption.metaDescription ?? activeOption.summary}
          </p>
        </div>

        {/* 3 Title SEO options */}
        <div className="mt-4 rounded-lg border border-line bg-raised p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold text-text">
              Chọn Title SEO ({activeOption.titleOptions.length} phương án · gợi
              ý 50–60 ký tự cho Rank Math)
            </p>
            <button
              type="button"
              className="text-xs font-medium text-accent hover:underline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(activeTitle);
                  onNotice(`Đã sao chép Title: "${activeTitle}"`);
                } catch {
                  onError(
                    "Không sao chép được vào clipboard. Hãy bôi đen title và copy thủ công.",
                  );
                }
              }}
            >
              Sao chép Title đang chọn
            </button>
          </div>
          <div className="mt-2.5 flex flex-col gap-2">
            {activeOption.titleOptions.map((title, tIdx) => {
              const len = title.length;
              const ideal = len >= 50 && len <= 60;
              return (
                <label
                  key={tIdx}
                  className={`flex cursor-pointer items-center justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${
                    activeTitleIdx === tIdx
                      ? "border-accent bg-surface"
                      : "border-line bg-surface/70 hover:bg-surface"
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <input
                      type="radio"
                      name={`title-${activeOption.id}`}
                      checked={activeTitleIdx === tIdx}
                      onChange={() =>
                        setSelectedTitleByOpt((prev) => ({
                          ...prev,
                          [activeOption.id]: tIdx,
                        }))
                      }
                    />
                    <span className="text-text">{title}</span>
                  </span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                      ideal
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-amber-100 text-amber-800"
                    }`}
                  >
                    {len} ký tự
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        {/* Slug & Meta Description (OL-03, OL-19) */}
        {(activeOption.slug || activeOption.metaDescription) && (
          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
            {activeOption.slug && (
              <div className="rounded-lg border border-[#e8eaf0] bg-[#f7faff] p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1a2850]">
                    Slug đề xuất (≤ 60 ký tự)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        activeOption.slug.length <= 60
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {activeOption.slug.length} ký tự
                    </span>
                    <button
                      type="button"
                      className="font-medium text-[#3b8cff] hover:underline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          activeOption.slug ?? "",
                        );
                        onNotice(`Đã sao chép Slug: "${activeOption.slug}"`);
                      }}
                    >
                      Sao chép
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 break-all font-mono text-xs text-[#243459]">
                  /{activeOption.slug}
                </p>
              </div>
            )}

            {activeOption.metaDescription && (
              <div className="rounded-lg border border-[#e8eaf0] bg-[#f7faff] p-3">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#1a2850]">
                    Meta description (120–160 ký tự)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        activeOption.metaDescription.length >= 120 &&
                        activeOption.metaDescription.length <= 160
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {activeOption.metaDescription.length} ký tự
                    </span>
                    <button
                      type="button"
                      className="font-medium text-[#3b8cff] hover:underline"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          activeOption.metaDescription ?? "",
                        );
                        onNotice("Đã sao chép Meta description.");
                      }}
                    >
                      Sao chép
                    </button>
                  </div>
                </div>
                <p className="mt-1.5 text-xs leading-5 text-[#243459]">
                  {activeOption.metaDescription}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Block 2: On-page Content Outline (H1 -> H2 -> H3) */}
      <section className="flex flex-col gap-3 rounded-xl border border-[#dfe8fb] bg-white p-5">
        <div className="flex flex-col gap-2 border-b border-[#eceef5] pb-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#5b6c93]">
              2. Dàn ý nội dung trên trang (On-page: H1 → H2 → H3)
            </p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-2.5 py-1 text-xs font-medium text-[#1a2850] hover:bg-[#f1f6ff]"
                onClick={() => {
                  setAiEditTarget(null);
                  setAiPreview(null);
                  setDraftH1(activeOption.suggestedH1);
                  setDraftSummary(activeOption.summary);
                  setEditingH1((v) => !v);
                }}
              >
                {editingH1 ? "Đóng" : "Sửa H1"}
              </button>
              <button
                type="button"
                className="rounded-lg border border-[#b9d0ff] bg-[#eaf1ff] px-2.5 py-1 text-xs font-medium text-[#1f6bff] hover:bg-[#d6e3ff]"
                onClick={() => openAiEdit("h1")}
              >
                AI sửa H1
              </button>
              <button
                type="button"
                className="text-xs font-medium text-[#3b8cff] hover:underline"
                onClick={() => {
                  void navigator.clipboard?.writeText(activeOption.suggestedH1);
                  onNotice(`Đã sao chép H1: "${activeOption.suggestedH1}"`);
                }}
              >
                Sao chép H1
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded bg-[#0f1b3d] px-2 py-0.5 font-mono text-xs font-bold text-white">
              H1
            </span>
            <h3 className="text-base font-bold text-[#0f1b3d]">
              {activeOption.suggestedH1}
            </h3>
          </div>
          <p className="text-sm text-[#43547d]">{activeOption.summary}</p>
        </div>

        {/* Manual edit H1 */}
        {editingH1 && (
          <div className="flex flex-col gap-2.5 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#43547d]">
                Tiêu đề H1
              </label>
              <input
                type="text"
                value={draftH1}
                onChange={(e) => setDraftH1(e.target.value)}
                className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#43547d]">
                Định hướng / Tóm tắt bài viết
              </label>
              <textarea
                rows={2}
                value={draftSummary}
                onChange={(e) => setDraftSummary(e.target.value)}
                className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs text-[#43547d]"
                onClick={() => setEditingH1(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingEdit}
                className={primaryBtn}
                onClick={() =>
                  void saveOptionPatch(
                    {
                      suggestedH1: draftH1.trim(),
                      summary: draftSummary.trim(),
                    },
                    "Đã lưu H1 & kiểm tra lại Rule.",
                  )
                }
              >
                {savingEdit ? "Đang lưu..." : "Lưu H1"}
              </button>
            </div>
          </div>
        )}

        {/* AI edit H1 */}
        {aiEditTarget?.target === "h1" && (
          <div className="flex flex-col gap-3 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-3.5">
            <p className="text-xs font-semibold text-[#1f6bff]">
              Nhờ AI viết lại H1 &amp; tóm tắt bài theo ý bạn
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={aiInstruction}
                onChange={(e) => setAiInstruction(e.target.value)}
                placeholder="VD: Viết H1 ngắn gọn, tự nhiên hơn cho khách hàng B2B..."
                className="flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
              />
              <button
                type="button"
                disabled={aiLoading}
                className={primaryBtn}
                onClick={() => void runAiEdit()}
              >
                {aiLoading && <span className="spinner" aria-hidden="true" />}
                {aiLoading ? "AI đang sửa..." : "Gửi AI sửa"}
              </button>
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs text-[#43547d]"
                onClick={() => {
                  setAiEditTarget(null);
                  setAiPreview(null);
                }}
              >
                Hủy
              </button>
            </div>
            {aiPreview?.target === "h1" && (
              <div className="rounded-lg border border-[#dbe0f5] bg-white p-3 text-xs">
                <p className="font-semibold text-[#0f1b3d]">
                  Đề xuất H1 mới: {aiPreview.proposedOption.suggestedH1}
                </p>
                <p className="mt-1 text-[#43547d]">
                  {aiPreview.proposedOption.summary}
                </p>
                <p className="mt-1 text-xs text-[#5b6c93]">
                  Ghi chú AI: {aiPreview.note}
                </p>
                <div className="mt-2.5 flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded-lg border border-[#d3def7] bg-white px-3 py-1 text-xs text-[#43547d]"
                    onClick={() => setAiPreview(null)}
                  >
                    Bỏ qua
                  </button>
                  <button
                    type="button"
                    disabled={savingEdit}
                    className={primaryBtn}
                    onClick={() =>
                      void saveOptionPatch(
                        {
                          suggestedH1: aiPreview.proposedOption.suggestedH1,
                          summary: aiPreview.proposedOption.summary,
                        },
                        "Đã áp dụng H1 mới từ AI.",
                      )
                    }
                  >
                    Áp dụng &amp; Lưu
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Sections list (H2/H3) for active option */}
        <div className="flex flex-col gap-2.5">
        {activeOption.sections.map((sec, secIdx) => {
          const checked = !excludedSectionIds.includes(sec.id);
          const groupBadge =
            sec.group === "mandatory"
              ? "bg-blue-50 text-blue-800 border-blue-200"
              : sec.group === "opportunity"
                ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                : "bg-purple-50 text-purple-800 border-purple-200";

          return (
            <article
              key={sec.id}
              className={`rounded-xl border bg-surface p-4 transition ${
                checked
                  ? "border-line"
                  : "border-line bg-raised opacity-60"
              } ${sec.tag === "h3" ? "ml-6" : ""}`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1"
                  aria-label={`Chọn mục ${sec.heading}`}
                  checked={checked}
                  onChange={(e) =>
                    setExcludedSectionIds((prev) =>
                      e.target.checked
                        ? prev.filter((id) => id !== sec.id)
                        : [...prev, sec.id],
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#eaf1ff] px-1.5 py-0.5 text-xs font-semibold uppercase text-[#1f6bff]">
                        {sec.tag}
                      </span>
                      <h3 className="text-sm font-semibold text-[#0f1b3d]">
                        {sec.heading}
                      </h3>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${groupBadge}`}
                      >
                        {OUTLINE_GROUP_LABELS[sec.group]}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        className="rounded border border-[#d3def7] bg-white px-2 py-0.5 text-[#243459] hover:bg-[#f1f6ff]"
                        onClick={() => {
                          setAiEditTarget(null);
                          setAiPreview(null);
                          setEditingSectionId(
                            editingSectionId === sec.id ? null : sec.id,
                          );
                          setDraftSecTag(sec.tag);
                          setDraftSecHeading(sec.heading);
                          setDraftSecReason(sec.reason);
                          setDraftSecGroup(sec.group);
                        }}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="rounded border border-[#b9d0ff] bg-[#eaf1ff] px-2 py-0.5 font-medium text-[#1f6bff] hover:bg-[#d6e3ff]"
                        onClick={() => openAiEdit("section", sec.id)}
                      >
                        AI sửa mục này
                      </button>
                      <button
                        type="button"
                        title="Đưa lên"
                        disabled={savingEdit || secIdx === 0}
                        className="rounded border border-[#dfe8fb] px-1.5 py-0.5 text-[#43547d] hover:bg-[#f1f6ff] disabled:opacity-40"
                        onClick={() => void moveSection(secIdx, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        title="Đưa xuống"
                        disabled={
                          savingEdit ||
                          secIdx === activeOption.sections.length - 1
                        }
                        className="rounded border border-[#dfe8fb] px-1.5 py-0.5 text-[#43547d] hover:bg-[#f1f6ff] disabled:opacity-40"
                        onClick={() => void moveSection(secIdx, 1)}
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        title="Xóa mục"
                        disabled={savingEdit}
                        className="rounded border border-red-200 px-1.5 py-0.5 text-red-600 hover:bg-red-50 disabled:opacity-40"
                        onClick={() => void deleteSection(sec.id)}
                      >
                        Xóa
                      </button>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-text">{sec.reason}</p>

                  {/* Manual inline edit for this section */}
                  {editingSectionId === sec.id && (
                    <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-3">
                      <div className="flex flex-wrap gap-2">
                        <select
                          value={draftSecTag}
                          onChange={(e) =>
                            setDraftSecTag(e.target.value as "h2" | "h3")
                          }
                          className="rounded-lg border border-[#d3def7] bg-white px-2.5 py-1.5 text-xs font-semibold uppercase"
                        >
                          <option value="h2">H2</option>
                          <option value="h3">H3</option>
                        </select>
                        <select
                          value={draftSecGroup}
                          onChange={(e) =>
                            setDraftSecGroup(
                              e.target.value as ReferenceOutlineGroup,
                            )
                          }
                          className="rounded-lg border border-[#d3def7] bg-white px-2.5 py-1.5 text-xs"
                        >
                          <option value="mandatory">Mục bắt buộc</option>
                          <option value="opportunity">Điểm khác biệt</option>
                          <option value="faq">Câu hỏi thường gặp</option>
                        </select>
                        <input
                          type="text"
                          value={draftSecHeading}
                          onChange={(e) => setDraftSecHeading(e.target.value)}
                          placeholder="Tiêu đề mục..."
                          className="min-w-[220px] flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
                        />
                      </div>
                      <input
                        type="text"
                        value={draftSecReason}
                        onChange={(e) => setDraftSecReason(e.target.value)}
                        placeholder="Ý triển khai / lý do..."
                        className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          className="rounded-lg border border-[#d3def7] bg-white px-3 py-1 text-xs text-[#43547d]"
                          onClick={() => setEditingSectionId(null)}
                        >
                          Hủy
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit || !draftSecHeading.trim()}
                          className={primaryBtn}
                          onClick={() => {
                            const nextSections = activeOption.sections.map(
                              (s) =>
                                s.id === sec.id
                                  ? {
                                      ...s,
                                      tag: draftSecTag,
                                      group: draftSecGroup,
                                      heading: draftSecHeading.trim(),
                                      reason:
                                        draftSecReason.trim() || s.reason,
                                    }
                                  : s,
                            );
                            void saveOptionPatch(
                              { sections: nextSections },
                              `Đã cập nhật mục "${draftSecHeading.trim()}".`,
                            );
                          }}
                        >
                          {savingEdit ? "Đang lưu..." : "Lưu mục"}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Localized AI edit for this section */}
                  {aiEditTarget?.target === "section" &&
                    aiEditTarget.sectionId === sec.id && (
                      <div className="mt-3 flex flex-col gap-2.5 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-3">
                        <p className="text-xs font-semibold text-[#1f6bff]">
                          Nhờ AI chỉnh sửa riêng mục này
                        </p>
                        <div className="flex flex-col gap-2 sm:flex-row">
                          <input
                            type="text"
                            value={aiInstruction}
                            onChange={(e) => setAiInstruction(e.target.value)}
                            placeholder="VD: Viết cụ thể hơn hoặc tách thành 1 H2 và 2 H3 về độ dày & khổ cuộn..."
                            className="flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={aiLoading}
                            className={primaryBtn}
                            onClick={() => void runAiEdit()}
                          >
                            {aiLoading && <span className="spinner" aria-hidden="true" />}
                            {aiLoading ? "AI đang sửa..." : "Gửi AI sửa"}
                          </button>
                          <button
                            type="button"
                            className="rounded-lg border border-[#d3def7] bg-white px-3 py-1 text-xs text-[#43547d]"
                            onClick={() => {
                              setAiEditTarget(null);
                              setAiPreview(null);
                            }}
                          >
                            Hủy
                          </button>
                        </div>

                        {aiPreview?.target === "section" &&
                          aiPreview.sectionId === sec.id && (
                            <div className="rounded-lg border border-[#dbe0f5] bg-white p-3 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#0f1b3d]">
                                  Đề xuất mới từ AI: {aiPreview.note}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                                    aiPreview.ruleReport.passed
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-amber-100 text-amber-800"
                                  }`}
                                >
                                  {aiPreview.ruleReport.passed
                                    ? "Đạt rule"
                                    : `${aiPreview.ruleReport.findings.length} lưu ý rule`}
                                </span>
                              </div>
                              <div className="mt-2 space-y-1.5">
                                {aiPreview.proposedOption.sections
                                  .filter(
                                    (s) =>
                                      s.id === sec.id ||
                                      s.id.startsWith(`${sec.id}-sub-`),
                                  )
                                  .map((ps) => (
                                    <div
                                      key={ps.id}
                                      className={`rounded border border-[#e8eaf0] bg-[#f7faff] p-2 ${
                                        ps.tag === "h3" ? "ml-4" : ""
                                      }`}
                                    >
                                      <span className="mr-1.5 rounded bg-[#eaf1ff] px-1.5 py-0.5 font-mono text-xs font-semibold uppercase text-[#1f6bff]">
                                        {ps.tag}
                                      </span>
                                      <span className="font-semibold text-[#0f1b3d]">
                                        {ps.heading}
                                      </span>
                                      <p className="mt-0.5 text-[#43547d]">
                                        {ps.reason}
                                      </p>
                                    </div>
                                  ))}
                              </div>
                              <div className="mt-3 flex justify-end gap-2">
                                <button
                                  type="button"
                                  className="rounded-lg border border-[#d3def7] bg-white px-3 py-1 text-xs text-[#43547d]"
                                  onClick={() => setAiPreview(null)}
                                >
                                  Bỏ qua
                                </button>
                                <button
                                  type="button"
                                  disabled={savingEdit}
                                  className={primaryBtn}
                                  onClick={() =>
                                    void saveOptionPatch(
                                      {
                                        sections:
                                          aiPreview.proposedOption.sections,
                                      },
                                      "Đã áp dụng mục mới từ AI & kiểm tra lại Rule.",
                                    )
                                  }
                                >
                                  {savingEdit ? "Đang lưu..." : "Áp dụng & Lưu"}
                                </button>
                              </div>
                            </div>
                          )}
                      </div>
                    )}

                  {sec.candidateIds.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="text-muted">Từ khóa gắn kèm:</span>
                      {sec.candidateIds.map((cid) => {
                        const c = candidateById.get(cid);
                        if (!c) return null;
                        const approved = effective(c.decision) === "approved";
                        return (
                          <span
                            key={cid}
                            className={`rounded-full px-2 py-0.5 ${
                              approved
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-raised text-text"
                            }`}
                          >
                            {effective(c.keyword)}
                            {approved ? " ✓" : ""}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {sec.evidenceUrls.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span>Nguồn đối thủ:</span>
                      {sec.evidenceUrls.map((url) => (
                        <a
                          key={url}
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          className="max-w-xs truncate text-accent hover:underline"
                        >
                          {url}
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </article>
          );
        })}
        </div>

        {/* Add new H2/H3 section */}
        {addingSection ? (
          <div className="mt-2 flex flex-col gap-2.5 rounded-lg border border-[#b9d0ff] bg-[#f4f8ff] p-3.5">
            <p className="text-xs font-semibold text-[#1a2850]">
              Thêm mục H2 / H3 mới vào dàn ý
            </p>
            <div className="flex flex-wrap gap-2">
              <select
                value={newSecTag}
                onChange={(e) => setNewSecTag(e.target.value as "h2" | "h3")}
                className="rounded-lg border border-[#d3def7] bg-white px-2.5 py-1.5 text-xs font-semibold uppercase"
              >
                <option value="h2">H2</option>
                <option value="h3">H3</option>
              </select>
              <input
                type="text"
                value={newSecHeading}
                onChange={(e) => setNewSecHeading(e.target.value)}
                placeholder="Nhập tiêu đề mục mới..."
                className="min-w-[220px] flex-1 rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-sm"
              />
            </div>
            <input
              type="text"
              value={newSecReason}
              onChange={(e) => setNewSecReason(e.target.value)}
              placeholder="Ghi chú ý triển khai (VD: Hướng dẫn cách chọn độ dày phù hợp)..."
              className="w-full rounded-lg border border-[#d3def7] bg-white px-3 py-1.5 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-[#d3def7] bg-white px-3 py-1 text-xs text-[#43547d]"
                onClick={() => setAddingSection(false)}
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={savingEdit || !newSecHeading.trim()}
                className={primaryBtn}
                onClick={() => {
                  const newSec: ReferenceOutlineSection = {
                    id: `${activeOption.id}-custom-${Date.now()}`,
                    tag: newSecTag,
                    heading: newSecHeading.trim(),
                    group: "opportunity",
                    reason:
                      newSecReason.trim() ||
                      "Mục bổ sung thủ công theo định hướng biên tập.",
                    candidateIds: [],
                    evidenceUrls: [],
                  };
                  setNewSecHeading("");
                  setNewSecReason("");
                  void saveOptionPatch(
                    { sections: [...activeOption.sections, newSec] },
                    `Đã thêm mục "${newSec.heading}" vào dàn ý.`,
                  );
                }}
              >
                {savingEdit ? "Đang thêm..." : "Thêm vào dàn ý"}
              </button>
            </div>
          </div>
        ) : (
          <div className="pt-1">
            <button
              type="button"
              className="rounded-lg border border-dashed border-[#c5cbe0] bg-[#f7faff] px-3.5 py-2 text-xs font-medium text-[#1f6bff] hover:bg-[#eaf1ff]"
              onClick={() => setAddingSection(true)}
            >
              + Thêm mục H2 / H3 mới
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function ApprovedTab({
  runId,
  approved,
  onUpdated,
  onError,
  onNotice,
  onSendToWriting,
}: {
  runId: number;
  approved: KeywordCandidateDto[];
  onUpdated: () => void;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
  onSendToWriting: () => void;
}) {
  const [handoff, setHandoff] = useState<ApprovedKeywordHandoff | null>(null);
  const [loadingHandoff, setLoadingHandoff] = useState(false);
  const [removing, setRemoving] = useState<number | null>(null);

  async function loadHandoff() {
    setLoadingHandoff(true);
    try {
      const data = await callBe(
        ApprovedKeywordHandoffSchema,
        `competitors/runs/${runId}/approved-keywords`,
      );
      setHandoff(data);
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setLoadingHandoff(false);
    }
  }

  async function removeApproval(id: number) {
    setRemoving(id);
    try {
      await callBe(
        anything,
        `competitors/candidates/${id}`,
        jsonBody("PATCH", { decision: "pending" }),
      );
      onNotice("Đã chuyển từ khóa về trạng thái chờ duyệt.");
      onUpdated();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setRemoving(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4">
        <div>
          <h2 className="text-base font-semibold">
            Từ khóa đã duyệt ({approved.length})
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Chỉ những từ khóa bạn duyệt ở đây mới được đưa sang bước tạo dàn ý
            sau này.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
            onClick={onSendToWriting}
          >
            Chuyển sang Viết bài →
          </button>
          <button
            type="button"
            className={secondaryBtn}
            disabled={loadingHandoff || approved.length === 0}
            onClick={() => void loadHandoff()}
          >
            {loadingHandoff
              ? "Đang tải handoff..."
              : "Xem JSON handoff cho Outline"}
          </button>
        </div>
      </div>

      {approved.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface p-10 text-center text-sm text-muted">
          Chưa có từ khóa nào được duyệt. Mở tab “Từ khóa đề xuất” để xem lý do
          và duyệt các từ khóa phù hợp.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-surface">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-raised text-xs text-muted">
              <tr>
                <th className="px-4 py-3 font-medium">Từ khóa</th>
                <th className="px-4 py-3 font-medium">Ý định</th>
                <th className="px-4 py-3 font-medium">Loại nội dung</th>
                <th className="px-4 py-3 font-medium">Điểm / Đồng thuận</th>
                <th className="px-4 py-3 font-medium">Bằng chứng</th>
                <th className="px-4 py-3 font-medium">Người duyệt</th>
                <th className="px-4 py-3 font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {approved.map((c) => {
                const intent = effective(c.intent);
                const ctype = effective(c.contentType);
                return (
                  <tr key={c.id} className="border-t border-line">
                    <td className="px-4 py-3 font-medium">
                      {effective(c.keyword)}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {intent ? INTENT_LABELS[intent] : "—"}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {ctype ? CONTENT_TYPE_LABELS[ctype] : "—"}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {c.consensus
                        ? c.consensus.score !== null
                          ? `${c.consensus.score}/100 · ${CONSENSUS_LABELS[c.consensus.state]}`
                          : `Chưa có điểm · ${CONSENSUS_LABELS[c.consensus.state]}`
                        : "Chưa đánh giá AI"}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      {c.evidence.length} nguồn
                    </td>
                    <td className="px-4 py-3 text-sm text-muted">
                      {c.decision.editedBy ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <button
                        type="button"
                        className="text-red-600 hover:underline disabled:opacity-50"
                        disabled={removing === c.id}
                        onClick={() => void removeApproval(c.id)}
                      >
                        Bỏ duyệt
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {handoff && (
        <section className="rounded-xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Dữ liệu từ khóa đã duyệt cho bước dàn ý (JSON)
            </h3>
            <button
              type="button"
              className={secondaryBtn}
              onClick={() => setHandoff(null)}
            >
              Đóng
            </button>
          </div>
          <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-raised p-3 text-xs text-text">
            {JSON.stringify(handoff, null, 2)}
          </pre>
        </section>
      )}
    </div>
  );
}

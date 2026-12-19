"use client";

import {
  AddManualCandidatesResultSchema,
  ArticleCreateSchema,
  ArticleDetailSchema,
  ArticleSummarySchema,
  CandidateListSchema,
  CompetitorRunSchema,
  CompetitorRunsResponseSchema,
  CompetitorWorkspaceSchema,
  CreateJobResponseSchema,
  JobStatusSchema,
  ProductGroupSchema,
  RunDetailSchema,
  SeoPipelineSchema,
  WritingStyleSchema,
  effective,
  type ArticleCreate,
  type CandidateDecision,
  type Intent,
  type PipelineItem,
  type ProductGroupDto,
  type ReferenceOutlineOption,
} from "@seo/shared";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, field, primary, Problem, Spinner, TaskLoading } from "../../_components/ui";
import { normalizeOutlineOptions } from "../../competitors/_components/workspace-helpers";
import { clusterRows } from "../../research/[id]/_utils/clusters";

const GroupsSchema = ProductGroupSchema.array();
const ArticlesSummarySchema = ArticleSummarySchema.array();

function isAllProductsGroup(name: string): boolean {
  const n = normalizeText(name);
  return n.includes("tat ca") || n === "all";
}

function matchProductGroup(
  focusKeyword: string,
  groups: ProductGroupDto[],
): { groupId: number; matched: boolean; groupName: string } {
  const fallback = groups.find((g) => isAllProductsGroup(g.name)) ?? groups[0] ?? { id: 36, name: "Tất cả sản phẩm" };
  const kw = normalizeText(focusKeyword);
  if (!kw || groups.length === 0) {
    return { groupId: fallback.id, matched: false, groupName: fallback.name };
  }

  const specific = groups.filter((g) => !isAllProductsGroup(g.name));
  // 1. Direct substring match with group name (longest name wins)
  const direct = [...specific]
    .sort((a, b) => b.name.length - a.name.length)
    .find((g) => {
      const gn = normalizeText(g.name);
      return gn.length >= 3 && (kw.includes(gn) || gn.includes(kw));
    });
  if (direct) return { groupId: direct.id, matched: true, groupName: direct.name };

  // 2. Common packaging synonym hints mapped to specific Hupuna groups
  const hints: Array<{ kwTerms: string[]; groupTerms: string[] }> = [
    { kwTerms: ["mang pe", "mang chit", "mang quan"], groupTerms: ["mang pe", "mang quan"] },
    { kwTerms: ["bang keo", "bang dinh"], groupTerms: ["bang keo", "bang dinh"] },
    { kwTerms: ["xop no", "xop hoi", "xop bong khi", "xop boc"], groupTerms: ["xop no", "xop hoi", "xop"] },
    { kwTerms: ["thung carton", "hop carton", "carton"], groupTerms: ["carton"] },
    { kwTerms: ["tui giay"], groupTerms: ["tui giay"] },
    { kwTerms: ["tui niem phong", "tui goi hang"], groupTerms: ["tui niem phong", "niem phong"] },
    { kwTerms: ["hop giay"], groupTerms: ["hop giay", "carton"] },
  ];
  for (const hint of hints) {
    if (!hint.kwTerms.some((t) => kw.includes(t))) continue;
    const found = specific.find((g) => {
      const gn = normalizeText(g.name);
      return hint.groupTerms.some((gt) => gn.includes(gt));
    });
    if (found) return { groupId: found.id, matched: true, groupName: found.name };
  }

  return { groupId: fallback.id, matched: false, groupName: fallback.name };
}

const STAGE_LABEL: Record<PipelineItem["stage"], { text: string; tone: string }> = {
  picked: { text: "1. Đã chọn cụm", tone: "bg-slate-100 text-slate-700" },
  analyzing_competitor: { text: "2. Đang soi đối thủ…", tone: "bg-amber-100 text-amber-800" },
  competitor_ready: { text: "2. Đã soi đối thủ", tone: "bg-blue-100 text-blue-800" },
  writing: { text: "3. Đang viết bài", tone: "bg-emerald-100 text-emerald-800" },
  done: { text: "Hoàn thành", tone: "bg-emerald-600 text-white" },
};

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

function mergeUniqueKeywords(focus: string, lists: string[][], max = 30): string[] {
  const seen = new Set<string>([normalizeText(focus)]);
  const out: string[] = [];
  for (const list of lists) {
    for (const raw of list) {
      const kw = raw.trim();
      const key = normalizeText(kw);
      if (!kw || seen.has(key)) continue;
      seen.add(key);
      out.push(kw);
      if (out.length >= max) return out;
    }
  }
  return out;
}

function buildCompetitorNotes(option: ReferenceOutlineOption | null, readablePages: number): string {
  const lines: string[] = [];
  if (readablePages > 0 && readablePages < 3) {
    lines.push(
      `Độ tin cậy thấp: chỉ đọc được ${readablePages} trang đối thủ. Chỉ dùng làm gợi ý, không xem là dữ kiện đã kiểm chứng.`,
    );
  }
  if (option) {
    lines.push(
      `[Tham khảo từ Nghiên cứu đối thủ — ${option.angle}]`,
      `Đối tượng: ${option.targetAudience}`,
      `Định hướng: ${option.summary}`,
    );
    if (option.titleOptions[0]) lines.push(`Title SEO đề xuất: ${option.titleOptions[0]}`);
    if (option.suggestedH1) lines.push(`H1 đề xuất: ${option.suggestedH1}`);
    if (option.slug) lines.push(`Slug đề xuất: /${option.slug}`);
    if (option.metaDescription) lines.push(`Meta description: ${option.metaDescription}`);
    if (option.sections.length > 0) {
      lines.push("Khung dàn ý H2/H3 tham khảo:");
      for (const sec of option.sections) {
        lines.push(`${sec.tag === "h3" ? "  - [H3]" : "- [H2]"} ${sec.heading} (${sec.reason})`);
      }
    }
  }
  return lines.join("\n");
}

export function PipelineWorkspace({ pipelineId }: { pipelineId: string }) {
  const router = useRouter();
  const pipeline = useLoad(SeoPipelineSchema, `pipelines/${encodeURIComponent(pipelineId)}`);
  const research = useLoad(
    RunDetailSchema,
    pipeline.data ? `research/runs/${pipeline.data.researchRunId}` : null,
  );
  const recentCompetitors = useLoad(CompetitorRunsResponseSchema, "competitors/runs?limit=40&offset=0");
  const productGroups = useLoad(GroupsSchema, "catalog/groups");
  const articlesSummary = useLoad(ArticlesSummarySchema, "writing/articles");

  const [activeClusterId, setActiveClusterId] = useState<number | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [autoAnalyzeOnPick, setAutoAnalyzeOnPick] = useState(true);
  const autoPickedSeedRef = useRef(false);
  const toggleClusterRef = useRef<(clusterId: number) => Promise<void>>(async () => {});
  const reloadRef = useRef({
    pipeline: () => {},
    research: () => {},
    workspace: () => {},
    candidates: () => {},
    recentCompetitors: () => {},
  });
  const [batchQueue, setBatchQueue] = useState<number[]>([]);
  const [jobState, setJobState] = useState<{
    id: string;
    clusterId: number;
    runId: number;
    label: string;
    kind: "serp" | "outline";
  } | null>(null);

  // Step 3 form state (overrides per active item)
  const [groupIdOverride, setGroupIdOverride] = useState<number | null>(null);
  const [tone, setTone] = useState<"tu_van" | "chuyen_gia" | "than_thien" | "thuyet_phuc">("tu_van");
  const [targetWords, setTargetWords] = useState<number>(1200);
  const [intentsOverride, setIntentsOverride] = useState<Intent[] | null>(null);
  const [intentLayout, setIntentLayout] = useState<"blocks" | "mixed">("blocks");
  const [pageTypeOverride, setPageTypeOverride] = useState<ArticleCreate["pageType"] | "auto">("auto");
  const [useCompetitorData, setUseCompetitorData] = useState(true);
  const [includeOutline, setIncludeOutline] = useState(true);
  const [autoWriteFull, setAutoWriteFull] = useState(true);
  const [draftKeyword, setDraftKeyword] = useState<Record<number, string>>({});
  const [draftCompKeyword, setDraftCompKeyword] = useState("");
  const [rightTabState, setRightTabState] = useState<{ clusterId: number; tab: 2 | 3 } | null>(null);

  const items = useMemo(() => pipeline.data?.items ?? [], [pipeline.data]);
  const effectiveClusterId = activeClusterId ?? items[0]?.clusterId ?? null;
  const activeItem = items.find((item) => item.clusterId === effectiveClusterId) ?? null;

  const activeTab: 2 | 3 =
    activeItem && rightTabState?.clusterId === activeItem.clusterId
      ? rightTabState.tab
      : activeItem?.articleId
        ? 3
        : 2;
  const setActiveTab = (tab: 2 | 3) => {
    if (activeItem) setRightTabState({ clusterId: activeItem.clusterId, tab });
  };

  const articleStatusById = useMemo(() => {
    const map = new Map<number, string>();
    for (const a of articlesSummary.data ?? []) map.set(a.id, a.status);
    return map;
  }, [articlesSummary.data]);

  const autoGroupMatch = useMemo(
    () => matchProductGroup(activeItem?.focusKeyword ?? "", productGroups.data ?? []),
    [activeItem?.focusKeyword, productGroups.data],
  );
  const resolvedGroupId = groupIdOverride ?? autoGroupMatch.groupId;

  const unanalyzedPickedItems = useMemo(
    () => items.filter((item) => !item.competitorRunId && item.stage === "picked"),
    [items],
  );

  const workspace = useLoad(
    CompetitorWorkspaceSchema,
    activeItem?.competitorRunId ? `competitors/runs/${activeItem.competitorRunId}/workspace` : null,
  );
  const candidates = useLoad(
    CandidateListSchema,
    activeItem?.competitorRunId
      ? `competitors/runs/${activeItem.competitorRunId}/candidates?limit=200&offset=0`
      : null,
  );

  const clusters = useMemo(() => (research.data ? clusterRows(research.data) : []), [research.data]);

  const matchingPastRun = useMemo(() => {
    if (!activeItem || activeItem.competitorRunId) return null;
    const key = normalizeText(activeItem.focusKeyword);
    return (
      (recentCompetitors.data?.items ?? []).find(
        (r) =>
          (r.status === "done" || r.status === "partial") &&
          normalizeText(r.clusterName) === key,
      ) ?? null
    );
  }, [activeItem, recentCompetitors.data]);

  const outlineOptions = useMemo(
    () => (workspace.data?.referenceOutline ? normalizeOutlineOptions(workspace.data.referenceOutline) : []),
    [workspace.data],
  );
  const effectiveUseCompetitor = Boolean(activeItem?.competitorRunId) && useCompetitorData;
  const selectedOption =
    effectiveUseCompetitor && includeOutline
      ? (outlineOptions.find((o) => o.id === activeItem?.selectedOptionId) ?? outlineOptions[0] ?? null)
      : null;

  const topCompetitorCandidates = useMemo(() => {
    if (!activeItem) return [];
    const focusKey = normalizeText(activeItem.focusKeyword);
    const all = (candidates.data?.items ?? []).filter((c) => {
      const dec = effective(c.decision);
      if (dec === "rejected") return false;
      if (normalizeText(effective(c.keyword)) === focusKey) return false;
      if (dec !== "approved" && c.consensus?.label === "loai") return false;
      return true;
    });

    const rankOf = (c: (typeof all)[number]) => {
      const isApproved = effective(c.decision) === "approved" ? 1 : 0;
      const labelRank =
        c.consensus?.label === "nen_viet" ? 2 : c.consensus?.label === "can_nhac" ? 1 : 0;
      const domains = new Set(c.evidence.map((e) => e.domain)).size;
      const evidenceCount = c.evidence.length;
      return { isApproved, labelRank, domains, evidenceCount };
    };

    const sorted = [...all].sort((a, b) => {
      const ra = rankOf(a);
      const rb = rankOf(b);
      return (
        rb.isApproved - ra.isApproved ||
        rb.labelRank - ra.labelRank ||
        rb.domains - ra.domains ||
        rb.evidenceCount - ra.evidenceCount
      );
    });

    const approved = sorted.filter((c) => effective(c.decision) === "approved");
    const rest = sorted.filter((c) => effective(c.decision) !== "approved");
    return [...approved, ...rest.slice(0, Math.max(0, 15 - approved.length))];
  }, [activeItem, candidates.data]);

  const mergedSecondary = useMemo(() => {
    if (!activeItem) return [];
    const fromComp = effectiveUseCompetitor ? topCompetitorCandidates.map((c) => effective(c.keyword)) : [];
    return mergeUniqueKeywords(activeItem.focusKeyword, [
      activeItem.clusterKeywords,
      fromComp,
    ]);
  }, [activeItem, effectiveUseCompetitor, topCompetitorCandidates]);

  const resolvedPageType: ArticleCreate["pageType"] = useMemo(() => {
    if (pageTypeOverride !== "auto") return pageTypeOverride;
    if (activeItem?.targetKind === "existing" && activeItem.sourceUrl) return "rewrite";
    if (selectedOption?.contentType === "product_page" || selectedOption?.contentType === "category_page") {
      return "product";
    }
    return "blog";
  }, [pageTypeOverride, activeItem, selectedOption]);

  const resolvedIntents: Intent[] = useMemo(() => {
    if (intentsOverride && intentsOverride.length > 0) return intentsOverride;
    if (selectedOption?.contentType === "blog") return ["informational"];
    if (selectedOption?.contentType === "product_page") return ["transactional"];
    if (selectedOption?.contentType === "category_page") return ["commercial"];
    return ["commercial"];
  }, [intentsOverride, selectedOption]);

  function toggleIntent(target: Intent) {
    const current = resolvedIntents;
    if (current.includes(target)) {
      if (current.length <= 1) return; // keep at least 1 intent
      setIntentsOverride(current.filter((item) => item !== target));
    } else if (current.length < 3) {
      setIntentsOverride([...current, target]);
    }
  }

  const researchStatus = research.data?.run.status ?? null;
  const researchRunning =
    researchStatus === "collecting" ||
    researchStatus === "filtering" ||
    researchStatus === "searching" ||
    researchStatus === "clustering";

  // Poll keyword research run while it is still running in the background
  useEffect(() => {
    if (!researchRunning) return;
    const timer = setInterval(() => {
      reloadRef.current.research();
    }, 2500);
    return () => clearInterval(timer);
  }, [researchRunning]);

  const compStatus = workspace.data?.run.status ?? null;
  const compRunning =
    compStatus === "queued" ||
    compStatus === "serp_loading" ||
    compStatus === "sitemap_loading" ||
    compStatus === "domain_loading" ||
    compStatus === "crawling" ||
    compStatus === "analyzing";

  // Poll competitor workspace while backend is still crawling/analyzing (even across page refresh)
  useEffect(() => {
    if (!activeItem?.competitorRunId || !compRunning) return;
    const timer = setInterval(() => {
      reloadRef.current.workspace();
      reloadRef.current.candidates();
    }, 2500);
    return () => clearInterval(timer);
  }, [activeItem?.competitorRunId, compRunning]);

  // Poll background competitor / outline job until complete
  useEffect(() => {
    if (!jobState) return;
    let cancelled = false;
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const status = await callBe(JobStatusSchema, `jobs/${encodeURIComponent(jobState.id)}`);
        if (cancelled) return;
        if (status.state === "completed") {
          const finished = jobState;
          const fresh = await callBe(
            CompetitorWorkspaceSchema,
            `competitors/runs/${finished.runId}/workspace`,
          ).catch(() => null);
          if (cancelled) return;

          const stillRunning =
            fresh &&
            ["queued", "serp_loading", "sitemap_loading", "domain_loading", "crawling", "analyzing"].includes(
              fresh.run.status,
            );
          if (stillRunning) {
            reloadRef.current.workspace();
            reloadRef.current.candidates();
            return;
          }

          clearInterval(timer);
          await callBe(
            SeoPipelineSchema,
            `pipelines/${encodeURIComponent(pipelineId)}/items/${finished.clusterId}`,
            jsonBody("PATCH", { competitorJobId: null, stage: "competitor_ready" }),
          );
          if (cancelled) return;
          reloadRef.current.pipeline();
          reloadRef.current.workspace();
          reloadRef.current.candidates();
          reloadRef.current.recentCompetitors();

          if (finished.kind === "serp" && includeOutline && !fresh?.referenceOutline) {
            try {
              const outlineJob = await callBe(
                CreateJobResponseSchema,
                `competitors/runs/${finished.runId}/reference-outline`,
                jsonBody("POST", {}),
              );
              if (!cancelled) {
                setJobState({
                  id: outlineJob.jobId,
                  clusterId: finished.clusterId,
                  runId: finished.runId,
                  label: "Đã quét xong đối thủ — AI đang tự tạo 3 phương án dàn ý…",
                  kind: "outline",
                });
                return;
              }
            } catch {
              // Keep SERP result even if outline generation cannot start automatically
            }
          }
          if (cancelled) return;
          setJobState(null);
          const hasBatchNext = batchQueue.length > 0;
          if (!hasBatchNext) {
            setRightTabState({ clusterId: finished.clusterId, tab: 3 });
          }
          setNotice(
            finished.kind === "serp"
              ? "Đã phân tích xong đối thủ — đã tự chuyển sang Bước 3 để bạn kiểm tra và tạo bài."
              : "Đã phân tích xong đối thủ và tạo 3 phương án dàn ý — đã tự chuyển sang Bước 3 để bạn kiểm tra và tạo bài.",
          );
          // If running a sequential batch queue, automatically kick off the next cluster
          if (hasBatchNext) {
            const [nextClusterId, ...restQueue] = batchQueue;
            setBatchQueue(restQueue);
            const nextItem = items.find((i) => i.clusterId === nextClusterId);
            if (nextItem && !nextItem.competitorRunId) {
              setActiveClusterId(nextClusterId);
              void runCompetitorAnalysis(nextItem);
            }
          }
        } else if (status.state === "failed") {
          clearInterval(timer);
          setJobState(null);
          setError(status.error || "Tác vụ phân tích đối thủ bị lỗi. Hãy thử lại.");
          await callBe(
            SeoPipelineSchema,
            `pipelines/${encodeURIComponent(pipelineId)}/items/${jobState.clusterId}`,
            jsonBody("PATCH", { competitorJobId: null, stage: "picked" }),
          ).catch(() => undefined);
          reloadRef.current.pipeline();
        }
      } catch {
        // Retry on next tick
      } finally {
        inFlight = false;
      }
    }, 2500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [jobState, pipelineId, includeOutline]);

  useEffect(() => {
    toggleClusterRef.current = toggleCluster;
    reloadRef.current = {
      pipeline: pipeline.reload,
      research: research.reload,
      workspace: workspace.reload,
      candidates: candidates.reload,
      recentCompetitors: recentCompetitors.reload,
    };
  });

  // Auto-pick the #1 (searched seed) cluster once keyword research finishes on a fresh pipeline
  useEffect(() => {
    if (
      autoPickedSeedRef.current ||
      !pipeline.data ||
      researchRunning ||
      items.length > 0 ||
      clusters.length === 0 ||
      busy !== "" ||
      jobState !== null ||
      compRunning
    ) {
      return;
    }
    const firstClusterId = clusters[0].cluster.id;
    const timer = setTimeout(() => {
      if (autoPickedSeedRef.current) return;
      autoPickedSeedRef.current = true;
      void toggleClusterRef.current(firstClusterId);
    }, 0);
    return () => clearTimeout(timer);
  }, [pipeline.data, researchRunning, items.length, clusters, busy, jobState, compRunning]);

  async function toggleCluster(clusterId: number) {
    const row = clusters.find((r) => r.cluster.id === clusterId);
    if (!row) return;
    setBusy(`cluster-${clusterId}`);
    setError(null);
    setNotice(null);
    try {
      const exists = items.some((i) => i.clusterId === clusterId);
      if (exists) {
        await callBe(
          SeoPipelineSchema,
          `pipelines/${encodeURIComponent(pipelineId)}/items/${clusterId}`,
          { method: "DELETE" },
        );
        if (effectiveClusterId === clusterId) setActiveClusterId(null);
      } else {
        const target = row.cluster.target ? effective(row.cluster.target) : null;
        const clusterKeywords = row.members
          .map((m) => m.text)
          .filter((t) => normalizeText(t) !== normalizeText(row.title));
        await callBe(
          SeoPipelineSchema,
          `pipelines/${encodeURIComponent(pipelineId)}/items`,
          jsonBody("POST", {
            clusterId,
            focusKeyword: row.title,
            clusterKeywords: clusterKeywords.slice(0, 40),
            targetKind: target?.kind === "existing" ? "existing" : "new",
            sourceUrl: target?.kind === "existing" ? target.url ?? null : null,
          }),
        );
        const existingComp = (recentCompetitors.data?.items ?? []).find(
          (r) =>
            (r.status === "done" || r.status === "partial") &&
            normalizeText(r.clusterName) === normalizeText(row.title),
        );
        if (existingComp) {
          await callBe(
            SeoPipelineSchema,
            `pipelines/${encodeURIComponent(pipelineId)}/items/${clusterId}`,
            jsonBody("PATCH", {
              competitorRunId: existingComp.id,
              competitorJobId: null,
              stage: "competitor_ready",
            }),
          );
          setNotice(`Đã tự động gắn kết quả phân tích đối thủ #${existingComp.id} (không tốn thêm lượt tìm SERP).`);
        } else if (autoAnalyzeOnPick && jobState === null && !compRunning) {
          const newItem: PipelineItem = {
            clusterId,
            focusKeyword: row.title,
            clusterKeywords: clusterKeywords.slice(0, 40),
            targetKind: target?.kind === "existing" ? "existing" : "new",
            sourceUrl: target?.kind === "existing" ? target.url ?? null : null,
            competitorRunId: null,
            competitorJobId: null,
            selectedOptionId: null,
            articleId: null,
            stage: "picked",
            updatedAt: new Date().toISOString(),
          };
          setActiveClusterId(clusterId);
          setGroupIdOverride(null);
          pipeline.reload();
          void runCompetitorAnalysis(newItem);
          return;
        }
        setActiveClusterId(clusterId);
        setGroupIdOverride(null);
      }
      pipeline.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function attachExistingCompetitor(item: PipelineItem, runId: number) {
    setBusy("competitor");
    setError(null);
    setNotice(null);
    try {
      await callBe(
        SeoPipelineSchema,
        `pipelines/${encodeURIComponent(pipelineId)}/items/${item.clusterId}`,
        jsonBody("PATCH", { competitorRunId: runId, competitorJobId: null, stage: "competitor_ready" }),
      );
      pipeline.reload();
      setNotice(`Đã gắn lại kết quả phân tích đối thủ #${runId} (không tốn thêm lượt quét SERP).`);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function runCompetitorAnalysis(item: PipelineItem) {
    setBusy("competitor");
    setError(null);
    setNotice(null);
    try {
      const run = await callBe(
        CompetitorRunSchema,
        "competitors/runs/direct",
        jsonBody("POST", { query: item.focusKeyword, mode: "keyword" }),
      );
      const job = await callBe(
        CreateJobResponseSchema,
        `competitors/runs/${run.id}/serp`,
        jsonBody("POST", {}),
      );
      await callBe(
        SeoPipelineSchema,
        `pipelines/${encodeURIComponent(pipelineId)}/items/${item.clusterId}`,
        jsonBody("PATCH", {
          competitorRunId: run.id,
          competitorJobId: job.jobId,
          stage: "analyzing_competitor",
        }),
      );
      pipeline.reload();
      setJobState({
        id: job.jobId,
        clusterId: item.clusterId,
        runId: run.id,
        label: `Đang quét SERP và phân tích đối thủ cho "${item.focusKeyword}"…`,
        kind: "serp",
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function generateOutlineOptions(item: PipelineItem) {
    if (!item.competitorRunId) return;
    setBusy("outline");
    setError(null);
    try {
      const job = await callBe(
        CreateJobResponseSchema,
        `competitors/runs/${item.competitorRunId}/reference-outline`,
        jsonBody("POST", {}),
      );
      setJobState({
        id: job.jobId,
        clusterId: item.clusterId,
        runId: item.competitorRunId,
        label: "AI đang tạo 3 phương án dàn ý từ đối thủ…",
        kind: "outline",
      });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function selectOutlineOption(item: PipelineItem, optionId: string) {
    setPageTypeOverride("auto");
    setIntentsOverride(null);
    try {
      await callBe(
        SeoPipelineSchema,
        `pipelines/${encodeURIComponent(pipelineId)}/items/${item.clusterId}`,
        jsonBody("PATCH", { selectedOptionId: optionId }),
      );
      pipeline.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    }
  }

  async function saveClusterKeywords(item: PipelineItem, nextKeywords: string[]) {
    setBusy(`kw-${item.clusterId}`);
    setError(null);
    try {
      await callBe(
        SeoPipelineSchema,
        `pipelines/${encodeURIComponent(pipelineId)}/items/${item.clusterId}`,
        jsonBody("PATCH", { clusterKeywords: nextKeywords.slice(0, 50) }),
      );
      pipeline.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function addCustomKeywords(item: PipelineItem) {
    const raw = (draftKeyword[item.clusterId] ?? "").trim();
    if (!raw) return;
    const additions = raw
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (additions.length === 0) return;
    const merged = mergeUniqueKeywords(item.focusKeyword, [item.clusterKeywords, additions], 50);
    setDraftKeyword((prev) => ({ ...prev, [item.clusterId]: "" }));
    await saveClusterKeywords(item, merged);
  }

  async function setCandidateDecision(runId: number, ids: number[], decision: CandidateDecision) {
    if (ids.length === 0) return;
    setBusy(`cand-${ids[0]}`);
    setError(null);
    try {
      await callBe(
        anything,
        `competitors/runs/${runId}/candidates/bulk-decision`,
        jsonBody("POST", { ids, decision }),
      );
      candidates.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function addManualCompetitorKeywords(runId: number) {
    const additions = draftCompKeyword
      .split(/[\r\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (additions.length === 0) return;
    setBusy("cand-add");
    setError(null);
    try {
      await callBe(
        AddManualCandidatesResultSchema,
        `competitors/runs/${runId}/candidates/manual`,
        jsonBody("POST", { keywords: additions.map((keyword) => ({ keyword })) }),
      );
      setDraftCompKeyword("");
      candidates.reload();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  async function createArticleAndOpen(item: PipelineItem) {
    setBusy("create-article");
    setError(null);
    try {
      const readablePages = (workspace.data?.pages ?? []).filter(
        (p) => (p.wordCount ?? 0) >= 120,
      ).length;
      const questions = (selectedOption?.sections ?? [])
        .filter((s) => s.group === "faq")
        .map((s) => s.heading.trim())
        .filter(Boolean)
        .slice(0, 10);

      const payload = ArticleCreateSchema.parse({
        focusKeyword: item.focusKeyword,
        secondaryKeywords: mergedSecondary,
        questions,
        groupId: resolvedGroupId,
        intent: resolvedIntents[0],
        intents: resolvedIntents,
        intentLayout,
        pageType: resolvedPageType,
        sourceUrl: resolvedPageType === "rewrite" ? item.sourceUrl : null,
        notes: effectiveUseCompetitor ? buildCompetitorNotes(selectedOption, readablePages) : "",
        facts: "",
        competitorRunId: effectiveUseCompetitor ? item.competitorRunId : null,
        style: WritingStyleSchema.parse({ tone, targetWords }),
      });

      const created = await callBe(
        ArticleDetailSchema,
        "writing/articles",
        jsonBody("POST", payload),
      );
      await callBe(
        SeoPipelineSchema,
        `pipelines/${encodeURIComponent(pipelineId)}/items/${item.clusterId}`,
        jsonBody("PATCH", { articleId: created.id, stage: "writing" }),
      );
      router.push(
        `/writing/${created.id}?autostart=${autoWriteFull ? "draft" : "outline"}&pipelineId=${encodeURIComponent(pipelineId)}`,
      );
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy("");
    }
  }

  if (!pipeline.data && !pipeline.error) return <Spinner />;
  if (pipeline.error || !pipeline.data) {
    return <Problem message={pipeline.error || "Không tìm thấy quy trình."} retry={pipeline.reload} />;
  }

  const currentStep = !activeItem ? 1 : activeTab;

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs text-muted">
            <Link href="/pipeline" className="hover:text-accent hover:underline">
              ← Danh sách Quy trình SEO
            </Link>
            <span>·</span>
            <Link
              href={`/research/${pipeline.data.researchRunId}`}
              className="hover:text-accent hover:underline"
            >
              Lượt từ khóa #{pipeline.data.researchRunId}
            </Link>
          </div>
          <h1 className="text-2xl font-bold tracking-tight">{pipeline.data.name}</h1>
        </div>
        <ol className="flex flex-wrap items-center gap-2 text-xs font-medium">
          {[
            { n: 1 as const, label: "1. Chọn cụm từ khóa" },
            { n: 2 as const, label: "2. Phân tích đối thủ" },
            { n: 3 as const, label: "3. Tạo bài & Viết SEO" },
          ].map((step) => {
            const clickable = Boolean(activeItem) && (step.n === 2 || step.n === 3);
            const cls = `rounded-full px-3 py-1 transition-colors ${
              currentStep === step.n
                ? "bg-accent text-white"
                : currentStep > step.n
                  ? "bg-emerald-100 text-emerald-800"
                  : "bg-slate-100 text-muted"
            }`;
            return (
              <li key={step.n}>
                {clickable ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab(step.n as 2 | 3)}
                    className={`${cls} cursor-pointer hover:opacity-90`}
                  >
                    {step.label}
                  </button>
                ) : (
                  <span className={`inline-block ${cls}`}>{step.label}</span>
                )}
              </li>
            );
          })}
        </ol>
      </header>

      {error && <Problem message={error} />}
      {notice && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{notice}</p>}
      {jobState && <TaskLoading label={jobState.label} />}
      {!jobState && compRunning && (
        <TaskLoading
          label={
            compStatus === "serp_loading"
              ? "Đang quét kết quả tìm kiếm Google (SERP)…"
              : compStatus === "sitemap_loading" || compStatus === "domain_loading"
                ? "Đang khám phá các trang đối thủ…"
                : compStatus === "crawling"
                  ? "Đang đọc nội dung các trang đối thủ…"
                  : "AI đang phân tích từ khóa và cấu trúc đối thủ…"
          }
        />
      )}

      <div className="grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-start">
        {/* CỘT TRÁI: BƯỚC 1 - CHỌN CỤM TỪ KHÓA */}
        <div className="lg:sticky lg:top-6">
        <Card title={`Bước 1 · Cụm từ khóa (${items.length}/${clusters.length} đã chọn)`}>
          {clusters.length > 0 && (
            <div className="mb-3 flex flex-col gap-2 border-b border-line pb-2.5">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-text">
                <input
                  type="checkbox"
                  checked={autoAnalyzeOnPick}
                  onChange={(e) => setAutoAnalyzeOnPick(e.target.checked)}
                />
                <span>Tự quét đối thủ ngay khi chọn cụm</span>
              </label>
              {unanalyzedPickedItems.length >= 2 && (
                <button
                  type="button"
                  className={button}
                  disabled={busy !== "" || jobState !== null || compRunning}
                  onClick={() => {
                    const [first, ...rest] = unanalyzedPickedItems;
                    setBatchQueue(rest.map((i) => i.clusterId));
                    setActiveClusterId(first.clusterId);
                    void runCompetitorAnalysis(first);
                  }}
                >
                  Soi đối thủ lần lượt ({unanalyzedPickedItems.length} cụm chưa quét) →
                </button>
              )}
              {batchQueue.length > 0 && (
                <p className="text-[11px] text-accent">
                  Hàng đợi tự động: còn {batchQueue.length} cụm tiếp theo…
                </p>
              )}
            </div>
          )}
          {!research.data && !research.error && <Spinner />}
          {research.error && <Problem message={research.error} retry={research.reload} />}
          {researchRunning && (
            <div className="flex flex-col gap-2 py-2">
              <TaskLoading
                label={
                  research.data?.run.progressLabel ||
                  (researchStatus === "collecting"
                    ? "Đang thu thập từ khóa gợi ý…"
                    : researchStatus === "filtering"
                      ? "AI đang lọc từ khóa đúng chủ đề…"
                      : researchStatus === "searching"
                        ? "Đang kiểm tra lượng tìm kiếm…"
                        : "AI đang phân cụm bài viết…")
                }
              />
              <p className="text-xs text-muted">
                Danh sách cụm từ khóa sẽ tự hiện ra ngay tại đây khi chạy xong — không cần chuyển trang.
              </p>
            </div>
          )}
          {researchStatus === "failed" && (
            <Problem
              message={research.data?.run.error || "Lượt nghiên cứu từ khóa gặp lỗi."}
              retry={research.reload}
            />
          )}
          {researchStatus === "awaiting_budget" && (
            <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <p>Lượt nghiên cứu từ khóa đang chờ xác nhận ngân sách trước khi phân cụm.</p>
              <Link href={`/research/${pipeline.data.researchRunId}`} className="font-semibold text-accent underline">
                Mở lượt #{pipeline.data.researchRunId} để xác nhận →
              </Link>
            </div>
          )}
          {researchStatus === "done" && clusters.length === 0 && (
            <p className="text-sm text-muted">Lượt nghiên cứu từ khóa này chưa có cụm bài viết nào.</p>
          )}
          <ul className="flex max-h-[68vh] flex-col gap-2 overflow-y-auto pr-1">
            {clusters.map((row) => {
              const picked = items.find((i) => i.clusterId === row.cluster.id);
              const isSelected = effectiveClusterId === row.cluster.id;
              const target = row.cluster.target ? effective(row.cluster.target) : null;
              return (
                <li
                  key={row.cluster.id}
                  className={`rounded-lg border p-2.5 text-sm transition-colors ${
                    isSelected
                      ? "border-accent bg-blue-50/60"
                      : picked
                        ? "border-emerald-200 bg-emerald-50/30"
                        : "border-line bg-surface"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="min-w-0 flex-1 text-left"
                      onClick={() => {
                        if (picked) {
                          setActiveClusterId(row.cluster.id);
                          setPageTypeOverride("auto");
                          setIntentsOverride(null);
                          setGroupIdOverride(null);
                        } else {
                          void toggleCluster(row.cluster.id);
                        }
                      }}
                    >
                      <p className="font-semibold text-text">{row.title}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {row.members.length} từ khóa ·{" "}
                        {target?.kind === "existing" ? "Tối ưu bài cũ" : "Bài mới"}
                        {row.volume ? ` · ${row.volume.toLocaleString("vi-VN")} vol` : ""}
                      </p>
                    </button>
                    <button
                      type="button"
                      className={`shrink-0 rounded-md px-2 py-1 text-xs font-medium ${
                        picked
                          ? "border border-line bg-surface text-muted hover:text-danger"
                          : "bg-accent text-white hover:opacity-90"
                      }`}
                      disabled={busy === `cluster-${row.cluster.id}`}
                      onClick={() => void toggleCluster(row.cluster.id)}
                    >
                      {busy === `cluster-${row.cluster.id}` ? "…" : picked ? "Bỏ" : "+ Chọn"}
                    </button>
                  </div>
                  {picked && (() => {
                    const liveStatus = picked.articleId ? articleStatusById.get(picked.articleId) : undefined;
                    const effectiveStage: PipelineItem["stage"] =
                      liveStatus === "approved" ? "done" : picked.stage;
                    return (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${STAGE_LABEL[effectiveStage].tone}`}>
                          {liveStatus === "approved" ? "✓ Đã duyệt bài" : STAGE_LABEL[effectiveStage].text}
                        </span>
                        {picked.articleId && (
                          <Link
                            href={`/writing/${picked.articleId}?pipelineId=${encodeURIComponent(pipelineId)}`}
                            className="text-[11px] font-medium text-accent hover:underline"
                          >
                            Bài #{picked.articleId} →
                          </Link>
                        )}
                      </div>
                    );
                  })()}
                  <details className="mt-2 border-t border-line/60 pt-1.5 text-xs">
                    <summary className="cursor-pointer select-none font-medium text-muted hover:text-text">
                      Xem {picked ? picked.clusterKeywords.length + 1 : row.members.length} từ khóa trong cụm
                    </summary>
                    {picked ? (
                      <div className="mt-2 flex flex-col gap-2">
                        <ul className="flex max-h-44 flex-col gap-1 overflow-y-auto pr-1">
                          <li className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-text">{picked.focusKeyword} (chính)</span>
                          </li>
                          {picked.clusterKeywords.map((kw) => (
                            <li key={kw} className="flex items-center justify-between gap-2 text-xs">
                              <span className="min-w-0 flex-1 break-words text-muted">{kw}</span>
                              <button
                                type="button"
                                aria-label={`Xóa từ khóa ${kw}`}
                                title="Xóa từ khóa này"
                                disabled={busy === `kw-${picked.clusterId}`}
                                className="shrink-0 rounded px-1 text-[11px] text-muted hover:bg-red-50 hover:text-danger"
                                onClick={() =>
                                  void saveClusterKeywords(
                                    picked,
                                    picked.clusterKeywords.filter((k) => k !== kw),
                                  )
                                }
                              >
                                ✕
                              </button>
                            </li>
                          ))}
                        </ul>
                        <div className="flex items-center gap-1.5 border-t border-line/60 pt-1.5">
                          <input
                            type="text"
                            className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-2 text-xs text-text focus:border-accent focus:outline-none"
                            placeholder="Thêm từ khóa (cách nhau dấu phẩy)…"
                            value={draftKeyword[picked.clusterId] ?? ""}
                            disabled={busy === `kw-${picked.clusterId}`}
                            onChange={(e) =>
                              setDraftKeyword((prev) => ({ ...prev, [picked.clusterId]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                void addCustomKeywords(picked);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="h-7 shrink-0 rounded bg-accent px-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                            disabled={busy === `kw-${picked.clusterId}` || !(draftKeyword[picked.clusterId] ?? "").trim()}
                            onClick={() => void addCustomKeywords(picked)}
                          >
                            + Thêm
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-1.5 flex flex-col gap-1.5">
                        <ul className="flex max-h-40 flex-col gap-1 overflow-y-auto pr-1">
                          {row.members.map((kw, idx) => (
                            <li key={kw.id} className="flex items-center justify-between gap-2 text-xs">
                              <span className={idx === 0 ? "font-semibold text-text" : "text-muted"}>
                                {kw.text}
                                {idx === 0 ? " (chính)" : ""}
                              </span>
                              {kw.volume !== null && (
                                <span className="shrink-0 tabular-nums text-[11px] text-muted">
                                  {kw.volume.toLocaleString("vi-VN")}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                        <p className="text-[11px] text-muted">Bấm <strong>+ Chọn</strong> cụm để xóa hoặc thêm từ khóa riêng.</p>
                      </div>
                    )}
                  </details>
                </li>
              );
            })}
          </ul>
        </Card>
        </div>

        {/* CỘT PHẢI: TAB BƯỚC 2 (ĐỐI THỦ) & BƯỚC 3 (VIẾT BÀI) */}
        <div className="flex min-w-0 flex-col gap-4">
          {!activeItem ? (
            <Card title="Chọn một cụm từ khóa bên trái để bắt đầu">
              <p className="text-sm text-muted">
                Bấm <strong>+ Chọn</strong> trên bất kỳ cụm bài viết nào ở Bước 1 để tiến hành phân tích đối thủ và tạo bài viết SEO.
              </p>
            </Card>
          ) : (
            <>
              <div
                role="tablist"
                aria-label="Các bước xử lý cụm từ khóa"
                className="grid grid-cols-2 gap-2 rounded-xl border border-line bg-surface p-1.5 shadow-xs"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 2}
                  onClick={() => setActiveTab(2)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-sm transition-colors ${
                    activeTab === 2
                      ? "bg-accent font-semibold text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate">Bước 2 · Phân tích đối thủ</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      activeTab === 2
                        ? "bg-white/20 text-white"
                        : activeItem.competitorRunId
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-muted"
                    }`}
                  >
                    {compRunning || jobState
                      ? "Đang quét…"
                      : activeItem.competitorRunId
                        ? "✓ Đã quét"
                        : "Chưa quét"}
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 3}
                  onClick={() => setActiveTab(3)}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3.5 py-2.5 text-left text-sm transition-colors ${
                    activeTab === 3
                      ? "bg-accent font-semibold text-white shadow-xs"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate">Bước 3 · Tạo bài & Viết SEO</span>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
                      activeTab === 3
                        ? "bg-white/20 text-white"
                        : activeItem.articleId
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-slate-100 text-muted"
                    }`}
                  >
                    {activeItem.articleId ? `Bài #${activeItem.articleId}` : "Sẵn sàng"}
                  </span>
                </button>
              </div>

              {/* BƯỚC 2: ĐỐI THỦ */}
              {activeTab === 2 && (
              <Card title={`Bước 2 · Phân tích đối thủ — "${activeItem.focusKeyword}"`}>
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${STAGE_LABEL[activeItem.stage].tone}`}>
                        {STAGE_LABEL[activeItem.stage].text}
                      </span>
                      {activeItem.targetKind === "existing" && activeItem.sourceUrl && (
                        <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                          Cập nhật bài cũ
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeItem.competitorRunId && (
                        <Link
                          href={`/competitors?runId=${activeItem.competitorRunId}`}
                          className={button}
                        >
                          Mở chi tiết đối thủ #{activeItem.competitorRunId} ↗
                        </Link>
                      )}
                      <button
                        type="button"
                        className={activeItem.competitorRunId ? button : primary}
                        disabled={busy !== "" || jobState !== null || compRunning}
                        onClick={() => void runCompetitorAnalysis(activeItem)}
                      >
                        {activeItem.competitorRunId ? "Quét lại đối thủ" : "Phân tích đối thủ ngay →"}
                      </button>
                    </div>
                  </div>

                  {!activeItem.competitorRunId && matchingPastRun && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
                      <span>
                        Đã có kết quả phân tích đối thủ <strong>#{matchingPastRun.id}</strong> cho từ khóa này. Dùng lại để tiết kiệm lượt tìm SERP?
                      </span>
                      <button
                        type="button"
                        className="rounded-md bg-blue-600 px-2.5 py-1 font-semibold text-white hover:bg-blue-700"
                        disabled={busy !== ""}
                        onClick={() => void attachExistingCompetitor(activeItem, matchingPastRun.id)}
                      >
                        Dùng lại kết quả #{matchingPastRun.id}
                      </button>
                    </div>
                  )}

                  {activeItem.competitorRunId && !workspace.data && !workspace.error && <Spinner />}
                  {activeItem.competitorRunId && workspace.data && (
                    <div className="flex flex-col gap-3 border-t border-line pt-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                        <span>
                          Đã quét <strong>{workspace.data.pages.length}</strong> trang đối thủ ·{" "}
                          <strong>{candidates.data?.items.length ?? 0}</strong> từ khóa đối thủ
                        </span>
                        {outlineOptions.length === 0 && (
                          <button
                            type="button"
                            className={button}
                            disabled={busy !== "" || jobState !== null}
                            onClick={() => void generateOutlineOptions(activeItem)}
                          >
                            + Tạo 3 phương án dàn ý đối thủ
                          </button>
                        )}
                      </div>

                      {candidates.data && (
                        <details className="rounded-lg border border-line bg-slate-50/70 p-2.5 text-xs">
                          <summary className="cursor-pointer select-none font-semibold text-text">
                            Top {topCompetitorCandidates.length} từ khóa đối thủ đã tự lọc (trên tổng{" "}
                            {candidates.data.items.length})
                          </summary>
                          <div className="mt-2.5 flex flex-col gap-2">
                            {topCompetitorCandidates.length === 0 ? (
                              <p className="text-muted">Chưa có từ khóa đối thủ nào phù hợp. Bạn có thể tự thêm bên dưới.</p>
                            ) : (
                              <ul className="flex max-h-52 flex-col gap-1 overflow-y-auto pr-1">
                                {topCompetitorCandidates.map((c) => {
                                  const kwText = effective(c.keyword);
                                  const domainCount = new Set(c.evidence.map((e) => e.domain)).size;
                                  return (
                                    <li
                                      key={c.id}
                                      className="flex items-center justify-between gap-2 rounded bg-surface px-2 py-1 text-xs"
                                    >
                                      <span className="min-w-0 flex-1 break-words text-text">{kwText}</span>
                                      <div className="flex shrink-0 items-center gap-1.5">
                                        {domainCount > 0 && (
                                          <span className="text-[11px] text-muted">{domainCount} web</span>
                                        )}
                                        <button
                                          type="button"
                                          aria-label={`Bỏ từ khóa đối thủ ${kwText}`}
                                          title="Xóa từ khóa này"
                                          disabled={busy === `cand-${c.id}`}
                                          onClick={() =>
                                            void setCandidateDecision(activeItem.competitorRunId!, [c.id], "rejected")
                                          }
                                          className="rounded px-1.5 py-0.5 text-[11px] text-muted hover:bg-red-50 hover:text-danger"
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    </li>
                                  );
                                })}
                              </ul>
                            )}
                            <div className="flex items-center gap-1.5 border-t border-line/70 pt-2">
                              <input
                                type="text"
                                className="h-7 min-w-0 flex-1 rounded border border-line bg-surface px-2 text-xs text-text focus:border-accent focus:outline-none"
                                placeholder="Tự thêm từ khóa đối thủ (cách nhau dấu phẩy)…"
                                value={draftCompKeyword}
                                disabled={busy === "cand-add"}
                                onChange={(e) => setDraftCompKeyword(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void addManualCompetitorKeywords(activeItem.competitorRunId!);
                                  }
                                }}
                              />
                              <button
                                type="button"
                                className="h-7 shrink-0 rounded bg-accent px-2.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
                                disabled={busy === "cand-add" || !draftCompKeyword.trim()}
                                onClick={() => void addManualCompetitorKeywords(activeItem.competitorRunId!)}
                              >
                                {busy === "cand-add" ? "…" : "+ Thêm"}
                              </button>
                            </div>
                          </div>
                        </details>
                      )}

                      {outlineOptions.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-text">
                            <input
                              type="checkbox"
                              checked={includeOutline}
                              onChange={(e) => setIncludeOutline(e.target.checked)}
                            />
                            <span>Kèm dàn ý tham khảo từ đối thủ sang Bước 3</span>
                            {!includeOutline && (
                              <span className="font-normal text-muted">
                                (bỏ chọn để chỉ lấy từ khóa, phần Viết bài sẽ tự lập dàn ý mới)
                              </span>
                            )}
                          </label>
                          {includeOutline && (
                            <>
                              <div className="grid gap-2 md:grid-cols-3">
                                {outlineOptions.map((opt) => {
                                  const active = selectedOption?.id === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => void selectOutlineOption(activeItem, opt.id)}
                                      className={`flex flex-col gap-1 rounded-lg border p-2.5 text-left text-xs transition-colors ${
                                        active
                                          ? "border-accent bg-blue-50/70 ring-1 ring-accent"
                                          : "border-line bg-surface hover:border-accent/50"
                                      }`}
                                    >
                                      <span className="font-semibold text-text">{opt.angle}</span>
                                      <span className="line-clamp-2 text-muted">{opt.summary}</span>
                                      <span className="mt-auto pt-1 text-[11px] font-medium text-accent">
                                        {opt.sections.length} mục H2/H3 {active ? "· Đang chọn ✓" : ""}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>

                              {selectedOption && (
                                <details open className="rounded-lg border border-line bg-slate-50/70 p-3 text-xs">
                                  <summary className="cursor-pointer select-none font-semibold text-text">
                                    Xem chi tiết dàn ý đang chọn: {selectedOption.angle}
                                  </summary>
                                  <div className="mt-2.5 flex flex-col gap-2">
                                    {selectedOption.titleOptions[0] && (
                                      <p>
                                        <span className="font-semibold text-text">Title SEO: </span>
                                        <span className="text-muted">{selectedOption.titleOptions[0]}</span>
                                      </p>
                                    )}
                                    {selectedOption.suggestedH1 && (
                                      <p>
                                        <span className="font-semibold text-text">H1 đề xuất: </span>
                                        <span className="text-muted">{selectedOption.suggestedH1}</span>
                                      </p>
                                    )}
                                    {selectedOption.metaDescription && (
                                      <p>
                                        <span className="font-semibold text-text">Meta: </span>
                                        <span className="text-muted">{selectedOption.metaDescription}</span>
                                      </p>
                                    )}
                                    {selectedOption.sections.length > 0 && (
                                      <div className="border-t border-line/70 pt-2">
                                        <p className="mb-1.5 font-semibold text-text">
                                          Khung H2/H3 ({selectedOption.sections.length} mục):
                                        </p>
                                        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto pr-1">
                                          {selectedOption.sections.map((sec) => (
                                            <li
                                              key={sec.id}
                                              className={`flex items-start gap-1.5 ${sec.tag === "h3" ? "pl-4" : ""}`}
                                            >
                                              <span
                                                className={`mt-0.5 shrink-0 rounded px-1 py-0.2 text-[10px] font-semibold uppercase ${
                                                  sec.tag === "h3"
                                                    ? "bg-slate-200 text-slate-700"
                                                    : "bg-blue-100 text-blue-800"
                                                }`}
                                              >
                                                {sec.tag}
                                              </span>
                                              <div className="min-w-0 flex-1">
                                                <p className="font-medium text-text">{sec.heading}</p>
                                                {sec.reason && <p className="text-[11px] text-muted">{sec.reason}</p>}
                                              </div>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    )}
                                  </div>
                                </details>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                    <span className="text-xs text-muted">
                      {activeItem.competitorRunId
                        ? `Đã sẵn sàng ${mergedSecondary.length} từ khóa phụ${selectedOption ? ` + dàn ý "${selectedOption.angle}"` : ""}.`
                        : "Bạn có thể quét đối thủ trước hoặc chuyển thẳng sang Bước 3."}
                    </span>
                    <button
                      type="button"
                      className={primary}
                      onClick={() => setActiveTab(3)}
                    >
                      Tiếp tục sang Bước 3 · Tạo bài →
                    </button>
                  </div>
                </div>
              </Card>
              )}

              {/* BƯỚC 3: TẠO BÀI & MỞ TRÌNH VIẾT (CÁCH A) */}
              {activeTab === 3 && (
              <Card title={`Bước 3 · Tạo bài & Viết SEO — "${activeItem.focusKeyword}"`}>
                <div className="flex flex-col gap-4">
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">Nhóm sản phẩm Hupuna</span>
                      <select
                        className={field}
                        value={resolvedGroupId}
                        onChange={(e) => setGroupIdOverride(Number(e.target.value))}
                      >
                        {(productGroups.data ?? [{ id: 36, name: "Tất cả sản phẩm" }]).map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name}
                          </option>
                        ))}
                      </select>
                      {groupIdOverride === null && (
                        <span className={`text-[11px] ${autoGroupMatch.matched ? "text-emerald-700" : "text-amber-700"}`}>
                          {autoGroupMatch.matched
                            ? `✓ Tự khớp theo từ khóa: ${autoGroupMatch.groupName}`
                            : "Sản phẩm mới / chưa khớp nhóm cụ thể — dùng nhóm chung để không gắn nhầm quy cách"}
                        </span>
                      )}
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">Loại trang</span>
                      <select
                        className={field}
                        value={resolvedPageType}
                        onChange={(e) => setPageTypeOverride(e.target.value as ArticleCreate["pageType"])}
                      >
                        <option value="blog">Bài blog / Hướng dẫn</option>
                        <option value="product">Trang sản phẩm / Danh mục</option>
                        {activeItem.sourceUrl && <option value="rewrite">Viết lại bài cũ</option>}
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">Giọng văn</span>
                      <select
                        className={field}
                        value={tone}
                        onChange={(e) => setTone(e.target.value as typeof tone)}
                      >
                        <option value="tu_van">Tư vấn</option>
                        <option value="chuyen_gia">Chuyên gia</option>
                        <option value="than_thien">Thân thiện</option>
                        <option value="thuyet_phuc">Thuyết phục</option>
                      </select>
                    </label>
                    <label className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">Độ dài bài</span>
                      <select
                        className={field}
                        value={targetWords}
                        onChange={(e) => setTargetWords(Number(e.target.value))}
                      >
                        <option value={800}>Khoảng 800 từ</option>
                        <option value={1200}>Khoảng 1.200 từ</option>
                        <option value={1500}>Khoảng 1.500 từ</option>
                        <option value={2000}>Khoảng 2.000 từ</option>
                      </select>
                    </label>
                  </div>

                  <div className="flex flex-col gap-2 text-sm">
                    <span className="font-medium">
                      Ý định tìm kiếm (chọn 1–3, mục chọn đầu là ý định chính)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["commercial", "Thương mại / So sánh"],
                          ["informational", "Tìm hiểu / Hướng dẫn"],
                          ["transactional", "Mua hàng / Báo giá"],
                        ] as [Intent, string][]
                      ).map(([code, label]) => {
                        const idx = resolvedIntents.indexOf(code);
                        const active = idx >= 0;
                        return (
                          <button
                            key={code}
                            type="button"
                            onClick={() => toggleIntent(code)}
                            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                              active
                                ? "border-accent bg-blue-50 text-accent"
                                : "border-line bg-surface text-muted hover:border-accent/50 hover:text-text"
                            }`}
                          >
                            {active ? (idx === 0 ? "★ " : "✓ ") : "+ "}
                            {label}
                            {idx === 0 ? " (chính)" : ""}
                          </button>
                        );
                      })}
                    </div>
                    {resolvedIntents.length > 1 && (
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
                        <span className="font-medium text-text">Bố cục nhiều ý định:</span>
                        <label className="flex cursor-pointer items-center gap-1">
                          <input
                            type="radio"
                            name="pipeline-intent-layout"
                            checked={intentLayout === "blocks"}
                            onChange={() => setIntentLayout("blocks")}
                          />
                          Chia khối theo ý định
                        </label>
                        <label className="flex cursor-pointer items-center gap-1">
                          <input
                            type="radio"
                            name="pipeline-intent-layout"
                            checked={intentLayout === "mixed"}
                            onChange={() => setIntentLayout("mixed")}
                          />
                          Trộn đều theo mạch đọc
                        </label>
                      </div>
                    )}
                  </div>

                  {activeItem.competitorRunId && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-text">
                      <input
                        type="checkbox"
                        checked={useCompetitorData}
                        onChange={(e) => setUseCompetitorData(e.target.checked)}
                      />
                      <span>
                        Sử dụng dữ liệu nghiên cứu đối thủ #{activeItem.competitorRunId} (từ khóa đối thủ & dàn ý tham khảo)
                      </span>
                    </label>
                  )}

                  <div className="rounded-lg border border-line bg-slate-50 p-3 text-xs text-muted">
                    <p className="font-medium text-text">
                      {effectiveUseCompetitor
                        ? `Dữ liệu sẽ tự động truyền sang bài viết (${mergedSecondary.length} từ khóa phụ đã gộp từ Cụm + Đối thủ):`
                        : `Dữ liệu sẽ tự động truyền sang bài viết (${mergedSecondary.length} từ khóa phụ từ Cụm từ khóa — không dùng dữ liệu đối thủ):`}
                    </p>
                    <p className="mt-1 line-clamp-2">
                      {mergedSecondary.length > 0 ? mergedSecondary.join(", ") : "Chỉ dùng từ khóa chính."}
                    </p>
                    {selectedOption && (
                      <p className="mt-1 text-emerald-700">
                        ✓ Kèm khung dàn ý tham khảo: <strong>{selectedOption.angle}</strong> ({selectedOption.sections.length} mục)
                      </p>
                    )}
                    {resolvedPageType === "rewrite" && activeItem.sourceUrl && (
                      <p className="mt-1 text-amber-800">
                        ✓ Chế độ cập nhật bài cũ: <strong>{activeItem.sourceUrl}</strong>
                      </p>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-text">
                    <input
                      type="checkbox"
                      checked={autoWriteFull}
                      onChange={(e) => setAutoWriteFull(e.target.checked)}
                    />
                    <span>Tự động duyệt dàn ý và viết full bài ngay</span>
                    <span className="font-normal text-muted">
                      (nếu dàn ý có lỗi chặn sẽ tự dừng lại cho bạn kiểm)
                    </span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    {activeItem.articleId ? (
                      <>
                        <Link
                          href={`/writing/${activeItem.articleId}?pipelineId=${encodeURIComponent(pipelineId)}`}
                          className={primary}
                        >
                          Mở bài viết #{activeItem.articleId} →
                        </Link>
                        <button
                          type="button"
                          className={button}
                          disabled={busy !== ""}
                          onClick={() => void createArticleAndOpen(activeItem)}
                        >
                          {busy === "create-article" ? "Đang tạo…" : "Tạo bản bài mới"}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className={primary}
                        disabled={busy !== "" || jobState !== null || compRunning}
                        onClick={() => void createArticleAndOpen(activeItem)}
                      >
                        {busy === "create-article"
                          ? "Đang tạo bài viết…"
                          : autoWriteFull
                            ? effectiveUseCompetitor
                              ? "Tạo bài & Tự động viết full bài →"
                              : "Tạo bài (chỉ dùng cụm từ khóa) & Tự động viết full bài →"
                            : effectiveUseCompetitor
                              ? "Tạo bài & Lập dàn ý ngay →"
                              : "Tạo bài (chỉ dùng cụm từ khóa) & Lập dàn ý →"}
                      </button>
                    )}
                    <button
                      type="button"
                      className={button}
                      onClick={() => setActiveTab(2)}
                    >
                      ← Xem lại Bước 2 (Đối thủ)
                    </button>
                  </div>
                </div>
              </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

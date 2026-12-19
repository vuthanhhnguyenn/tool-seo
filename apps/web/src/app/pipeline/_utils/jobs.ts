import type { PipelineItem } from "@seo/shared";

export type PipelineJob = {
  id: string;
  clusterId: number;
  runId: number;
  label: string;
  kind: "serp" | "outline";
  /** Run the cluster had before a new scan: put back when the new scan fails. */
  previousRunId?: number | null;
};

/** The first waiting cluster that still needs a scan; removed or already scanned clusters are skipped. */
export function nextQueued(queue: number[], items: PipelineItem[]): { next: PipelineItem | null; rest: number[] } {
  for (let i = 0; i < queue.length; i++) {
    const next = items.find((item) => item.clusterId === queue[i] && !item.competitorRunId && item.stage === "picked");
    if (next) return { next, rest: queue.slice(i + 1) };
  }
  return { next: null, rest: [] };
}

/** A job saved on an item whose page was closed before it finished. */
export function unfinishedJob(items: PipelineItem[]): PipelineJob | null {
  const item = items.find((i) => i.competitorJobId && i.competitorRunId);
  if (!item) return null;
  const kind = item.stage === "analyzing_competitor" ? "serp" : "outline";
  return {
    id: item.competitorJobId!,
    clusterId: item.clusterId,
    runId: item.competitorRunId!,
    label: kind === "serp"
      ? `Đang quét SERP và phân tích đối thủ cho "${item.focusKeyword}"…`
      : `AI đang tạo 3 phương án dàn ý cho "${item.focusKeyword}"…`,
    kind,
  };
}

/** Items whose cluster disappeared when the research was clustered again (clusters get new ids). */
export function orphanItems(items: PipelineItem[], clusterIds: number[]): PipelineItem[] {
  const known = new Set(clusterIds);
  return items.filter((item) => !known.has(item.clusterId));
}

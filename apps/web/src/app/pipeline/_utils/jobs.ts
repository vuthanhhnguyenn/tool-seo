import { frameFor, type CompetitorReading, type PipelineAuto, type PipelineItem } from "@seo/shared";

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

/** The next step a pipeline takes by itself for its one researched keyword; null when it waits or is finished. */
export function autoStep(auto: PipelineAuto | null, item: PipelineItem | null): "scan" | "write" | null {
  if (!auto || !item || item.articleId || item.competitorJobId) return null;
  if (!item.competitorRunId) return "scan";
  return item.stage === "competitor_ready" ? "write" : null;
}

/**
 * Words for the new article: the middle length of the full Vietnamese articles, within what readers finish.
 * Each kind of article has its own room: a lookup article explains every group of codes, a page for one product stays short.
 */
export function suggestedWords(reading: CompetitorReading | null, keyword = "", pageType = "blog", frame?: string): number {
  const [least, most] = frameFor(keyword, pageType, frame).words;
  const counts = (reading?.sources ?? [])
    .filter((s) => s.origin === "vn" && s.points.length > 0 && (s.wordCount ?? 0) >= 500)
    .map((s) => s.wordCount!)
    .sort((a, b) => a - b);
  if (counts.length === 0) return Math.min(most, Math.max(1500, least));
  return Math.min(most, Math.max(least, Math.round(counts[Math.floor(counts.length / 2)] / 100) * 100));
}

/** Items whose cluster disappeared when the research was clustered again (clusters get new ids). */
export function orphanItems(items: PipelineItem[], clusterIds: number[]): PipelineItem[] {
  const known = new Set(clusterIds);
  return items.filter((item) => !known.has(item.clusterId));
}

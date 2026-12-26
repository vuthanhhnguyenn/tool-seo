import { PipelineItemSchema, type CompetitorReading, type PipelineItem } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { autoStep, nextQueued, orphanItems, suggestedWords, unfinishedJob } from "./jobs";

const item = (clusterId: number, more = {}) =>
  PipelineItemSchema.parse({ clusterId, focusKeyword: `từ ${clusterId}`, updatedAt: "", ...more });

describe("pipeline jobs", () => {
  it("skips removed and scanned clusters, and empties the queue when none is left", () => {
    const items = [item(2, { competitorRunId: 9, stage: "competitor_ready" }), item(3), item(4)];
    expect(nextQueued([1, 2, 3, 4], items)).toMatchObject({ next: { clusterId: 3 }, rest: [4] });
    expect(nextQueued([1, 2], items)).toEqual({ next: null, rest: [] });
  });

  it("finds the job to follow again after a reload", () => {
    expect(unfinishedJob([item(1)])).toBeNull();
    expect(unfinishedJob([item(1), item(2, { competitorRunId: 5, competitorJobId: "j", stage: "analyzing_competitor" })]))
      .toMatchObject({ id: "j", clusterId: 2, runId: 5, kind: "serp" });
    expect(unfinishedJob([item(2, { competitorRunId: 5, competitorJobId: "o", stage: "competitor_ready" })])?.kind).toBe("outline");
  });

  it("lists items left without a cluster", () => {
    expect(orphanItems([item(1), item(2)], [2, 8]).map((i) => i.clusterId)).toEqual([1]);
  });
});

describe("autoStep", () => {
  const auto = { until: "outline", pageType: "blog", frame: "auto", facts: "" } as const;
  const one = (more: Partial<PipelineItem> = {}) =>
    ({
      clusterId: 1, focusKeyword: "tiêu chuẩn fefco", clusterKeywords: [], targetKind: "new", sourceUrl: null,
      competitorRunId: null, competitorJobId: null, selectedOptionId: null, articleId: null, stage: "picked", updatedAt: "", ...more,
    }) as PipelineItem;

  it("scans first, writes when the scan is ready, then stops", () => {
    expect(autoStep(auto, one())).toBe("scan");
    expect(autoStep(auto, one({ competitorRunId: 5, competitorJobId: "j", stage: "analyzing_competitor" }))).toBeNull();
    expect(autoStep(auto, one({ competitorRunId: 5, stage: "competitor_ready" }))).toBe("write");
    expect(autoStep(auto, one({ competitorRunId: 5, stage: "writing", articleId: 9 }))).toBeNull();
    expect(autoStep(null, one())).toBeNull();
  });
});

describe("suggestedWords", () => {
  const reading = (counts: number[]) =>
    ({ sources: counts.map((wordCount) => ({ origin: "vn", points: ["a"], wordCount })) }) as unknown as CompetitorReading;
  it("follows the middle article within limits", () => {
    expect(suggestedWords(null)).toBe(1500);
    expect(suggestedWords(reading([1430, 1840, 9000]))).toBe(1800);
    expect(suggestedWords(reading([100, 600]))).toBe(1200);
    expect(suggestedWords(reading([5000]))).toBe(2500);
    expect(suggestedWords(reading([900]), "mã FEFCO")).toBe(3000);
    expect(suggestedWords(reading([900]), "thùng carton 5 lớp")).toBe(1200);
  });
});

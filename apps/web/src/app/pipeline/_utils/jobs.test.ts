import { PipelineItemSchema } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { nextQueued, orphanItems, unfinishedJob } from "./jobs";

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

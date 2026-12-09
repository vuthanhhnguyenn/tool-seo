import { describe, expect, it } from "vitest";
import type { RunDetailDto } from "@seo/shared";
import { computeResearchMetrics } from "./research-metrics";

const NOW = "2026-12-09T00:00:00.000Z";
const ed = <T,>(ai: T) => ({
  ai,
  aiReason: "test",
  edited: null,
  editedBy: null,
  editedAt: null,
});

describe("computeResearchMetrics", () => {
  const detail = {
    run: {
      id: 1,
      seeds: ["màng PE"],
      status: "done",
      progress: 100,
      progressLabel: null,
      error: null,
      newProduct: false,
      createdAt: NOW,
      updatedAt: NOW,
    },
    keywords: [
      {
        id: 1,
        runId: 1,
        text: "màng PE quấn pallet giá sỉ",
        source: "suggest",
        volume: 1200,
        status: ed("keep"),
        clusterId: ed(10),
        groupId: ed(1),
        location: ed(null),
        doubtful: false,
        confidence: 0.9,
        suggestion: "keep",
        dropReason: null,
      },
      {
        id: 2,
        runId: 1,
        text: "màng PE",
        source: "seed",
        volume: 5400,
        status: ed("keep"),
        clusterId: ed(10),
        groupId: ed(1),
        location: ed(null),
        doubtful: false,
        confidence: 0.95,
        suggestion: "keep",
        dropReason: null,
      },
      {
        id: 3,
        runId: 1,
        text: "màng PE bọc thực phẩm có độc không",
        source: "suggest",
        volume: 400,
        status: ed("review"),
        clusterId: ed(11),
        groupId: ed(1),
        location: ed(null),
        doubtful: false,
        confidence: 0.7,
        suggestion: "keep",
        dropReason: null,
      },
    ],
    clusters: [
      {
        id: 10,
        runId: 1,
        name: ed("Màng PE quấn hàng"),
        intent: ed("commercial"),
        headKeywordId: ed(2),
      },
      {
        id: 11,
        runId: 1,
        name: ed("Hỏi đáp màng PE"),
        intent: ed("informational"),
        headKeywordId: ed(3),
      },
    ],
    notes: [],
  } as unknown as RunDetailDto;

  it("aggregates full-run volume, intent breakdown, top clusters and viability score", () => {
    const m = computeResearchMetrics(detail, "all");
    expect(m.scopeBadge).toBe("Toàn lượt nghiên cứu");
    expect(m.totalKeywords).toBe(3);
    expect(m.totalVolume).toBe(7000);
    expect(m.quickWinsCount).toBe(2);
    expect(m.topClusters).toHaveLength(2);
    expect(m.topClusters[0]?.id).toBe(10);
    expect(m.viabilityScore).toBeGreaterThanOrEqual(15);
    expect(m.viabilityScore).toBeLessThanOrEqual(98);
    expect(m.checklist).toHaveLength(4);
  });

  it("scopes metrics dynamically when a specific Topic Cluster is selected", () => {
    const m = computeResearchMetrics(detail, 10);
    expect(m.scopeBadge).toBe("Topic Cluster");
    expect(m.scopeTitle).toBe("Màng PE quấn hàng");
    expect(m.totalKeywords).toBe(2);
    expect(m.totalVolume).toBe(6600);
    expect(m.commercialBuyerPct).toBe(100);
  });
});

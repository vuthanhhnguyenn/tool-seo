import { describe, expect, it } from "vitest";
import {
  WritingBatchCreateSchema,
  WritingBatchPreviewSchema,
  WritingBatchSelectionSchema,
} from "./writing-batch.schema";

const selection = {
  topics: [{ keyword: "hộp carton", clusterId: 12, notes: "Dùng cho hàng dễ vỡ" }],
  voices: ["tu_van", "chuyen_gia"],
};

describe("writing batch contract", () => {
  it("defaults to one advisory voice and rejects duplicate or oversized selections", () => {
    expect(WritingBatchSelectionSchema.parse({ topics: [{ keyword: "hộp carton" }] })).toMatchObject({
      mode: "mock",
      voices: ["tu_van"],
    });
    const topics = Array.from({ length: 21 }, (_, index) => ({ keyword: "chủ đề " + index }));
    expect(WritingBatchSelectionSchema.safeParse({ ...selection, topics: topics.slice(0, 11) }).success).toBe(true);
    expect(WritingBatchSelectionSchema.safeParse({ ...selection, topics }).success).toBe(false);
    expect(WritingBatchSelectionSchema.safeParse({ ...selection, voices: ["tu_van", "chuyen_gia", "than_thien"] }).success).toBe(false);
    expect(WritingBatchSelectionSchema.safeParse({ ...selection, voices: ["tu_van", "tu_van"] }).success).toBe(false);
    expect(WritingBatchSelectionSchema.safeParse({ ...selection, topics: [selection.topics[0], { ...selection.topics[0], keyword: " HỘP CARTON " }] }).success).toBe(false);
  });

  it("represents a mock estimate without implying a paid price", () => {
    expect(WritingBatchPreviewSchema.parse({
      estimateVersion: "a".repeat(64),
      mode: "mock",
      topicCount: 1,
      articleCount: 2,
      sources: { clusterTopics: 1, keywordTopics: 0, externalLookups: 0 },
      estimatedCost: 0,
      currency: "USD",
      costCap: 0,
      cost: "0 USD (mock)",
      source: "Không gọi AI",
      priceStatus: "disabled",
      canRun: true,
      reason: "Chưa nối hàng đợi và khôi phục",
    })).toMatchObject({ mode: "mock", estimatedCost: 0, priceStatus: "disabled" });
  });

  it("requires an idempotency key and a zero-cost confirmation", () => {
    const valid = {
      ...selection,
      requestId: "00000000-0000-4000-8000-000000000001",
      confirmation: { estimateVersion: "a".repeat(64), costCap: 0 },
    };
    expect(WritingBatchCreateSchema.safeParse(valid).success).toBe(true);
    expect(WritingBatchCreateSchema.safeParse({
      ...valid,
      confirmation: { ...valid.confirmation, costCap: 1 },
    }).success).toBe(false);
  });

  it("accepts direct live keywords with optional compatible snapshots and bounded USD confirmation", () => {
    const snapshotId = `snap_${"a".repeat(32)}`;
    const live = {
      mode: "live",
      topics: [{ keyword: "hộp carton", snapshotId }],
      voices: ["tu_van"],
    };
    expect(WritingBatchSelectionSchema.safeParse(live).success).toBe(true);
    expect(WritingBatchSelectionSchema.safeParse({
      ...live,
      topics: [{ keyword: "hộp carton" }, { keyword: "màng PE" }],
      voices: ["tu_van", "chuyen_gia"],
    }).success).toBe(true);
    expect(WritingBatchSelectionSchema.safeParse({
      ...live,
      voices: ["tu_van", "chuyen_gia", "than_thien"],
    }).success).toBe(false);
    expect(WritingBatchSelectionSchema.safeParse({
      ...live,
      topics: [live.topics[0], { keyword: "hộp carton", clusterId: 9, snapshotId }],
    }).success).toBe(false);
    expect(WritingBatchCreateSchema.safeParse({
      ...live,
      requestId: "00000000-0000-4000-8000-000000000002",
      confirmation: { estimateVersion: "b".repeat(64), costCap: 0.123456 },
    }).success).toBe(true);
    expect(WritingBatchCreateSchema.safeParse({
      ...live,
      requestId: "00000000-0000-4000-8000-000000000003",
      confirmation: { estimateVersion: "b".repeat(64), costCap: 0.1234567 },
    }).success).toBe(false);
  });

  it("accepts a live estimate with unavailable pricing but never makes it runnable by schema alone", () => {
    const estimate = WritingBatchPreviewSchema.parse({
      estimateVersion: "c".repeat(64), mode: "live", topicCount: 1, articleCount: 1,
      sources: { clusterTopics: 0, keywordTopics: 1, externalLookups: 0 },
      estimatedCost: 0, currency: "USD", costCap: 0, cost: "Unavailable", source: "Live",
      priceStatus: "unavailable", canRun: false, reason: "Pricing unavailable",
    });
    expect(estimate).toMatchObject({ mode: "live", priceStatus: "unavailable", canRun: false });
  });
});

import { describe, expect, it } from "vitest";
import {
  CreateCompetitorRunSchema,
  CompetitorInsightSchema,
  CompetitorDomainKeywordSchema,
  MAX_COMPETITOR_URLS_PER_RUN,
  SelectCompetitorPagesSchema,
} from "./competitor.schema";

describe("CreateCompetitorRunSchema", () => {
  it("requires a positive cluster id", () => {
    expect(CreateCompetitorRunSchema.safeParse({ clusterId: 12 }).success).toBe(
      true,
    );
    expect(CreateCompetitorRunSchema.safeParse({ clusterId: 0 }).success).toBe(
      false,
    );
  });

  it("accepts up to 20 selected pages and rejects more", () => {
    const urls = Array.from(
      { length: MAX_COMPETITOR_URLS_PER_RUN + 1 },
      (_, i) => `https://example.com/page-${i}`,
    );
    expect(
      SelectCompetitorPagesSchema.safeParse({
        urls: urls.slice(0, MAX_COMPETITOR_URLS_PER_RUN),
      }).success,
    ).toBe(true);
    expect(SelectCompetitorPagesSchema.safeParse({ urls }).success).toBe(false);
  });
});

describe("CompetitorInsightSchema", () => {
  it("accepts an evidence-backed insight shape", () => {
    const insight = CompetitorInsightSchema.parse({
      summary: "Các trang top đều giải thích quy cách.",
      mandatoryTopics: ["quy cách"],
      missingTopics: ["kinh nghiệm chọn mua"],
      weakPoints: ["thiếu ví dụ thực tế"],
      opportunities: ["bổ sung catalog sản phẩm"],
      suggestedStructure: ["H1", "H2 Quy cách", "H2 Cách chọn"],
      priorities: [
        {
          topic: "Cách chọn",
          priority: "high",
          reason: "Nhiều đối thủ bỏ qua.",
          evidenceUrls: ["https://competitor.example/page"],
        },
      ],
      evidenceUrls: ["https://competitor.example/page"],
    });
    expect(insight.priorities[0].priority).toBe("high");
  });
});

describe("CompetitorDomainKeywordSchema", () => {
  it("accepts persisted, source-attributed organic ranking data", () => {
    expect(
      CompetitorDomainKeywordSchema.parse({
        id: 1,
        runId: 2,
        keyword: "màng pe",
        rankGroup: 3,
        rankAbsolute: 3,
        searchVolume: 590,
        url: "https://example.com/products/pe",
        title: "Màng PE",
        provider: "dataforseo",
        locationName: "Vietnam",
        languageName: "Vietnamese",
        fetchedAt: "2026-01-01T00:00:00.000Z",
      }).provider,
    ).toBe("dataforseo");
    expect(
      CompetitorDomainKeywordSchema.safeParse({
        id: 1,
        runId: 2,
        keyword: "màng pe",
        rankGroup: 0,
        rankAbsolute: null,
        searchVolume: null,
        url: "https://example.com/products/pe",
        title: null,
        provider: "unknown",
        locationName: "Vietnam",
        languageName: "Vietnamese",
        fetchedAt: "2026-01-01T00:00:00.000Z",
      }).success,
    ).toBe(false);
  });
});

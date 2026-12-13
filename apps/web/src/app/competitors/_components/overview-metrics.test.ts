import { describe, expect, it } from "vitest";
import type { CompetitorWorkspace, KeywordCandidateDto } from "@seo/shared";
import { buildCandidatesCsv, computeOverviewMetrics } from "./overview-metrics";

const NOW = "2026-12-09T00:00:00.000Z";

function editable<T>(ai: T) {
  return { ai, aiReason: "test", edited: null, editedBy: null, editedAt: null };
}

function makeCandidate(
  id: number,
  keyword: string,
  opts: {
    volume?: number;
    intent?: "informational" | "commercial" | "transactional";
    label?: "nen_viet" | "can_nhac" | "loai";
  } = {},
): KeywordCandidateDto {
  return {
    id,
    runId: 1,
    normalizedKey: keyword.toLowerCase(),
    keyword: editable(keyword),
    variants: [],
    evidence: [],
    metrics: opts.volume
      ? [
          {
            name: "search_volume",
            value: opts.volume,
            provider: "keywordtool",
            fetchedAt: NOW,
            url: null,
          },
        ]
      : [],
    intentHint: opts.intent ?? "commercial",
    intent: editable(opts.intent ?? "commercial"),
    contentType: editable("product_page"),
    decision: editable("pending"),
    consensus: opts.label
      ? {
          state: "consensus",
          label: opts.label,
          score: opts.label === "nen_viet" ? 85 : 55,
          needsReview: false,
          reviewersOk: 3,
          reviewersTotal: 3,
          votes: { fit: 3, not_fit: 0, unsure: 0 },
          intent: opts.intent ?? "commercial",
          contentType: "product_page",
          factors: {
            productFit: 0.9,
            businessFit: 0.85,
            intentFit: 0.8,
            evidence: 0.8,
            agreement: 0.9,
          },
          explanation: ["Tốt"],
          computedAt: NOW,
        }
      : null,
    reviews: [],
    createdAt: NOW,
    updatedAt: NOW,
  };
}

describe("overview-metrics", () => {
  it("computes total free volume, quick wins, intent breakdown, difficulty and viability score", () => {
    const ws = {
      run: {
        id: 1,
        clusterId: null,
        researchMode: "keyword",
        clusterName: "màng PE",
        intent: "commercial",
        focusKeyword: "màng PE",
        secondaryKeywords: [],
        status: "done",
        selectedUrls: [],
        notes: [],
        error: null,
        startedBy: "tester",
        createdAt: NOW,
        updatedAt: NOW,
      },
      serpResults: [],
      domainKeywords: [],
      pages: [
        {
          id: 1,
          runId: 1,
          url: "https://a.vn",
          domain: "a.vn",
          title: "A",
          metaDescription: null,
          snippet: null,
          position: 1,
          h1: "A",
          pageType: "product",
          httpStatus: 200,
          wordCount: 1000,
          contentExcerpt: null,
          schemaTypes: null,
          crawlError: null,
          fetchedAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          id: 2,
          runId: 1,
          url: "https://b.vn",
          domain: "b.vn",
          title: "B",
          metaDescription: null,
          snippet: null,
          position: 2,
          h1: "B",
          pageType: "blog",
          httpStatus: 200,
          wordCount: 1600,
          contentExcerpt: null,
          schemaTypes: null,
          crawlError: null,
          fetchedAt: NOW,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      sections: [],
      classifications: [
        {
          id: 1,
          runId: 1,
          pageId: 1,
          kind: editable("product"),
          intent: editable("transactional"),
          confidence: 0.9,
          method: "rule",
          signals: [],
          ambiguous: false,
          updatedAt: NOW,
        },
        {
          id: 2,
          runId: 1,
          pageId: 2,
          kind: editable("news_blog"),
          intent: editable("informational"),
          confidence: 0.85,
          method: "rule",
          signals: [],
          ambiguous: false,
          updatedAt: NOW,
        },
      ],
      latestRound: null,
      referenceOutline: null,
      semanticKeywords: null,
      candidateStats: {
        total: 2,
        approved: 0,
        rejected: 0,
        needsReview: 0,
        unreviewed: 0,
      },
    } as unknown as CompetitorWorkspace;

    const candidates = [
      makeCandidate(1, "màng PE quấn pallet giá sỉ", {
        volume: 1200,
        intent: "commercial",
        label: "nen_viet",
      }),
      makeCandidate(2, "màng PE", {
        volume: 5400,
        intent: "informational",
        label: "can_nhac",
      }),
    ];

    const m = computeOverviewMetrics(ws, candidates);
    expect(m.totalVolume).toBe(6600);
    expect(m.volumeKnownCount).toBe(2);
    expect(m.quickWinsCount).toBe(1);
    expect(m.commercialBuyerPct).toBe(50);
    expect(m.viabilityScore).toBeGreaterThanOrEqual(15);
    expect(m.viabilityScore).toBeLessThanOrEqual(98);
    expect(m.wordCountStats?.median).toBe(1300);
    expect(m.checklist).toHaveLength(4);
  });

  it("exports UTF-8 BOM CSV with escaped quotes", () => {
    const csv = buildCandidatesCsv([
      makeCandidate(1, 'màng PE "khổ 50cm", giá sỉ', {
        volume: 800,
        label: "nen_viet",
      }),
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"màng PE ""khổ 50cm"", giá sỉ"');
    expect(csv).toContain("Long-tail");
    expect(csv).toContain("800");
  });
});

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { CompetitorWorkspace } from "@seo/shared";
import {
  countPagesByKind,
  filterCompetitorItems,
  parseManualKeywordLines,
} from "./workspace-helpers";

const sampleWorkspace: CompetitorWorkspace = {
  run: {
    id: 1,
    clusterId: null,
    researchMode: "keyword",
    clusterName: "hộp carton",
    intent: null,
    focusKeyword: "hộp carton",
    secondaryKeywords: [],
    status: "done",
    selectedUrls: ["https://a.vn/sp", "https://b.vn/job"],
    notes: [],
    error: null,
    startedBy: "dev@hupuna.com",
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
  },
  serpResults: [
    {
      url: "https://a.vn/sp",
      normalizedUrl: "a.vn/sp",
      domain: "a.vn",
      title: "Hộp carton",
      snippet: "",
      position: 1,
    },
    {
      url: "https://b.vn/job",
      normalizedUrl: "b.vn/job",
      domain: "b.vn",
      title: "Tuyển dụng",
      snippet: "",
      position: 2,
    },
  ],
  domainKeywords: [],
  pages: [
    {
      id: 10,
      runId: 1,
      url: "https://a.vn/sp",
      domain: "a.vn",
      title: "Hộp carton",
      metaDescription: null,
      snippet: null,
      position: 1,
      h1: "Hộp carton",
      pageType: "product",
      httpStatus: 200,
      wordCount: 300,
      crawlError: null,
      fetchedAt: "2026-12-05T00:00:00.000Z",
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: 11,
      runId: 1,
      url: "https://b.vn/job",
      domain: "b.vn",
      title: "Tuyển dụng",
      metaDescription: null,
      snippet: null,
      position: 2,
      h1: null,
      pageType: "unknown",
      httpStatus: 200,
      wordCount: 150,
      crawlError: null,
      fetchedAt: "2026-12-05T00:00:00.000Z",
      createdAt: "2026-12-05T00:00:00.000Z",
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
  ],
  sections: [],
  classifications: [
    {
      id: 1,
      runId: 1,
      pageId: 10,
      kind: { ai: "product", edited: null, editedBy: null, editedAt: null },
      intent: {
        ai: "transactional",
        edited: null,
        editedBy: null,
        editedAt: null,
      },
      confidence: 0.9,
      method: "rule",
      signals: ["schema.org:Product"],
      ambiguous: false,
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
    {
      id: 2,
      runId: 1,
      pageId: 11,
      kind: { ai: "irrelevant", edited: null, editedBy: null, editedAt: null },
      intent: { ai: null, edited: null, editedBy: null, editedAt: null },
      confidence: 0.9,
      method: "rule",
      signals: ["tuyển dụng"],
      ambiguous: false,
      updatedAt: "2026-12-05T00:00:00.000Z",
    },
  ],
  latestRound: null,
  referenceOutline: null,
  candidateStats: {
    total: 0,
    approved: 0,
    rejected: 0,
    needsReview: 0,
    unreviewed: 0,
  },
};

describe("Competitor workspace helpers and UI contract", () => {
  it("counts pages by effective kind and filters irrelevant pages", () => {
    const counts = countPagesByKind(sampleWorkspace.classifications);
    expect(counts.product).toBe(1);
    expect(counts.irrelevant).toBe(1);

    const filtered = filterCompetitorItems(sampleWorkspace, {
      kind: "all",
      intent: "all",
      hideIrrelevant: true,
    });
    expect(filtered).toHaveLength(1);
    expect(filtered[0].serp.url).toBe("https://a.vn/sp");
  });

  it("removes the outline editor and renders the 4 keyword research tabs + states", () => {
    const source = readFileSync(
      resolve(__dirname, "competitor-dashboard.tsx"),
      "utf8",
    );
    expect(source).not.toContain("Dàn ý bài viết");
    expect(source).not.toContain("competitor-outline");
    expect(source).not.toContain("+ Outline");

    expect(source).toContain("Tổng quan");
    expect(source).toContain("Đối thủ");
    expect(source).toContain("Từ khóa đề xuất");
    expect(source).toContain("Dàn ý tham khảo");
    expect(source).toContain("Đã duyệt");
    expect(source).toContain("Không có bằng chứng nguồn");
    expect(source).toContain("Kết quả một phần");
    expect(source).toContain("Đang tải dữ liệu nghiên cứu");
    expect(source).toContain("+ Thêm từ khóa ngoài");
    expect(source).toContain("Chọn Title SEO");
  });

  it("parses pasted manual keywords with optional volume", () => {
    expect(
      parseManualKeywordLines(
        "màng pe quấn tay, 1.200\nmàng pe bọc đồ\t880\nmàng pe là gì\n",
      ),
    ).toEqual([
      { keyword: "màng pe quấn tay", volume: 1200 },
      { keyword: "màng pe bọc đồ", volume: 880 },
      { keyword: "màng pe là gì", volume: null },
    ]);
  });
});

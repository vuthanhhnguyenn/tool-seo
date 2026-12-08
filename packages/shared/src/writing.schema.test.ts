import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ArticleCreateSchema,
  ArticleDetailSchema,
  ArticleFactsSchema,
  DraftAiEditSchema,
  ExportPackageSchema,
  OutlineDocSchema,
  ReviewEditsSchema,
  WritingStyleSchema,
} from "./writing.schema";
import { ArticleCheckRequestSchema, OutlineBriefSchema, OutlineSectionSchema } from "./rules.schema";

const fixture = JSON.parse(readFileSync(new URL("../fixtures/writing-detail.json", import.meta.url), "utf8"));

describe("writing contract", () => {
  it("accepts the shared article detail fixture without losing a field", () => {
    expect(ArticleDetailSchema.parse(fixture)).toEqual(fixture);
  });

  it("requires an instruction for a custom AI edit", () => {
    expect(DraftAiEditSchema.safeParse({ sectionIndex: 0, selection: null, action: "custom", instruction: null }).success).toBe(false);
    expect(DraftAiEditSchema.safeParse({ sectionIndex: -1, selection: null, action: "shorter", instruction: null }).success).toBe(true);
  });

  it("defaults the optional inputs of a new article", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 })).toMatchObject({ intent: "commercial", pageType: "blog", secondaryKeywords: [] });
  });

  it("gives a new article the default tone and shape, within limits", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 }).style).toEqual({ tone: "tu_van", toneNote: "", h2Count: null, allowH3: true, targetWords: 1200 });
    expect(WritingStyleSchema.safeParse({ h2Count: 9 }).success).toBe(false);
    expect(WritingStyleSchema.safeParse({ targetWords: 400 }).success).toBe(false);
  });

  it("fills the angle of an old outline section from its goal", () => {
    const old = OutlineSectionSchema.parse({
      heading: "Chọn thùng", level: 2, goal: "giúp chọn", secondary: ["hộp"], sourceIds: ["SP-1"], targetWords: 200,
    });
    expect(old.angle).toBe("giúp chọn");
    expect(old.mustCover).toEqual([]);
    expect(old.terms).toEqual([]);
    expect(old.needsData).toEqual([]);
  });

  it("keeps the angle and scope of a new outline section", () => {
    const fresh = OutlineSectionSchema.parse({
      heading: "Chọn thùng", level: 2, angle: "Chọn thùng nào cho đồ nặng", mustCover: ["3 lớp cứng hơn"],
      secondary: [], terms: ["sóng B"], needsData: ["giá theo cỡ"], targetWords: 200,
    });
    expect(fresh.angle).toBe("Chọn thùng nào cho đồ nặng");
  });

  it("accepts an article check without sources and fills the new context", () => {
    const req = ArticleCheckRequestSchema.parse({
      draft: { focusKeyword: "thùng carton", sections: [{ heading: "Chọn thùng", level: 2, text: "Nội dung." }] },
    });
    expect(req.sources).toEqual([]);
    expect(req.facts).toBe("");
    expect(req.catalogText).toBe("");
    expect(req.terms).toEqual([]);
    expect(req.longTail).toEqual([]);
  });

  it("gives the outline and the brief their new planning fields", () => {
    const doc = OutlineDocSchema.parse({
      outline: { titles: ["A", "B", "C"], meta: "mô tả", slug: "a", focusKeyword: "thùng carton", sections: [], faq: [] },
      chosenTitle: 0,
      brief: { intent: "informational", pageType: "blog" },
    });
    expect(doc.outline).toMatchObject({ reader: "", articleGoal: "", entities: [] });
    expect(doc.brief).toMatchObject({ keywordSet: { longTail: [], lsi: [], semantic: [] }, competitorHeadings: [], facts: "" });
    const withKeyword = OutlineBriefSchema.parse({
      intent: "commercial", pageType: "blog",
      keywordSet: { longTail: [{ keyword: "thùng carton giá bao nhiêu", source: "paa", volume: 90 }] },
    });
    expect(withKeyword.keywordSet.longTail[0]).toMatchObject({ source: "paa", volume: 90 });
  });

  it("caps the whole-article review at 12 edits", () => {
    const edit = { sectionIndex: 1, quote: "câu cũ", replacement: "câu mới", reason: "lặp ý với mục 2", kind: "lap_y" as const };
    expect(ReviewEditsSchema.safeParse({ edits: [edit] }).success).toBe(true);
    expect(ReviewEditsSchema.safeParse({ edits: Array.from({ length: 13 }, () => edit) }).success).toBe(false);
  });

  it("accepts the facts body of an article, within the length limit", () => {
    expect(ArticleFactsSchema.parse({ facts: "Giao trong 2 ngày", competitorRunId: 7 })).toMatchObject({ competitorRunId: 7 });
    expect(ArticleFactsSchema.safeParse({ facts: "x".repeat(2001) }).success).toBe(false);
  });

  it("carries the facts, the competitor run and the FAQ schema", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 })).toMatchObject({ facts: "", competitorRunId: null });
    const exported = ExportPackageSchema.parse({
      title: "T", meta: "M", slug: "t", focusKeyword: "a", secondaryKeywords: [], html: "<p>x</p>", faq: [], faqHtml: "", images: [],
    });
    expect(exported.faqSchema).toBe("");
  });
});

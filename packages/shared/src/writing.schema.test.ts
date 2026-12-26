import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ArticleCreateSchema,
  ArticleDetailSchema,
  ArticleFactsSchema,
  ArticleProductListSchema,
  ArticleProductsSchema,
  DraftAiEditSchema,
  DraftDocSchema,
  LinkSuggestionsSchema,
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

  it("round-trips an exact selection and accepts legacy requests", () => {
    const legacy = { sectionIndex: -1, selection: " áo ", action: "natural", instruction: null };
    const range = { versionId: 3, start: 5, end: 9, textHash: "a".repeat(64) };
    expect(DraftAiEditSchema.parse(legacy)).toEqual(legacy);
    expect(DraftAiEditSchema.parse({ ...legacy, range })).toEqual({ ...legacy, range });
    for (const invalid of [
      { ...legacy, selection: "" },
      { ...legacy, selection: null, range },
      { ...legacy, range: null },
      { ...legacy, range: { ...range, textHash: "invalid" } },
      { ...legacy, range: { ...range, end: range.start } },
    ]) {
      expect(DraftAiEditSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it("defaults the optional inputs of a new article", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 })).toMatchObject({ intent: "commercial", pageType: "blog", researchMode: false, secondaryKeywords: [] });
    expect(ArticleCreateSchema.safeParse({ focusKeyword: "a", groupId: 1, pageType: "research" }).success).toBe(false);
  });

  it("keeps one to three distinct intents and a layout for a new article", () => {
    const base = { focusKeyword: "a", groupId: 1 };
    const plain = ArticleCreateSchema.parse(base);
    expect(plain.intentLayout).toBe("blocks");
    expect(plain.intents).toBeUndefined();
    expect(ArticleCreateSchema.parse({ ...base, intents: ["commercial", "transactional"], intentLayout: "mixed" })).toMatchObject({
      intents: ["commercial", "transactional"], intentLayout: "mixed",
    });
    expect(ArticleCreateSchema.safeParse({ ...base, intents: ["commercial", "commercial"] }).success).toBe(false);
    expect(ArticleCreateSchema.safeParse({ ...base, intents: [] }).success).toBe(false);
    expect(ArticleCreateSchema.safeParse({ ...base, intents: ["informational", "commercial", "transactional", "navigational"] }).success).toBe(false);
  });

  it("reads an article detail saved before several intents as its one intent", () => {
    const { intents, intentLayout, ...old } = fixture;
    void intents; void intentLayout;
    expect(ArticleDetailSchema.parse(old)).toMatchObject({ intents: [fixture.intent], intentLayout: "blocks" });
  });

  it("gives a new article the default tone and shape, within limits", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 }).style).toEqual({ tone: "tu_van", toneNote: "", h2Count: null, allowH3: true, targetWords: 1200, addLinks: true, frame: "auto" });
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

  it("keeps the intent of an outline section only when it has one", () => {
    const base = { heading: "Đặt mua", level: 2, angle: "a", secondary: [], targetWords: 200 };
    expect(OutlineSectionSchema.parse({ ...base, intent: "transactional" }).intent).toBe("transactional");
    expect("intent" in OutlineSectionSchema.parse(base)).toBe(false);
    expect(OutlineSectionSchema.safeParse({ ...base, intent: "mua" }).success).toBe(false);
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
      autoFixed: null,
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

  it("reads a brief saved before several intents as its one intent", () => {
    expect(OutlineBriefSchema.parse({ intent: "informational", pageType: "blog" })).toMatchObject({
      intents: ["informational"], intentLayout: "blocks",
    });
    expect(
      OutlineBriefSchema.parse({ intent: "commercial", intents: ["commercial", "transactional"], intentLayout: "mixed", pageType: "blog" }),
    ).toMatchObject({ intents: ["commercial", "transactional"], intentLayout: "mixed" });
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

  it("keeps an old article detail without productIds working, and checks the product body", () => {
    const { productIds: _omit, ...old } = fixture;
    expect(ArticleDetailSchema.parse(old)).toMatchObject({ productIds: null });
    expect(ArticleProductsSchema.parse({ productIds: null }).productIds).toBeNull();
    expect(ArticleProductsSchema.parse({ productIds: [] }).productIds).toEqual([]);
    for (const bad of [[1, 1], [0], [-1], Array.from({ length: 21 }, (_, i) => i + 1)])
      expect(ArticleProductsSchema.safeParse({ productIds: bad }).success).toBe(false);
    expect(ArticleProductListSchema.parse({ auto: true, items: [{ id: 1, name: "A" }] }).items[0]).toMatchObject({ price: null, syncedAt: null });
  });

  it("carries the facts, the competitor run and the FAQ schema", () => {
    expect(ArticleCreateSchema.parse({ focusKeyword: "a", groupId: 1 })).toMatchObject({ facts: "", competitorRunId: null });
    const exported = ExportPackageSchema.parse({
      title: "T", meta: "M", slug: "t", focusKeyword: "a", secondaryKeywords: [], html: "<p>x</p>", faq: [], faqHtml: "", images: [],
    });
    expect(exported.faqSchema).toBe("");
  });
});

describe("link suggestions", () => {
  it("reads the writer answer", () => {
    const got = LinkSuggestionsSchema.parse({
      suggestions: [{
        sectionIndex: 0, targetId: "post:1", anchor: "hộp carton", quote: "hộp carton", start: 0, end: 10, versionId: 2,
        url: "https://hupuna.com/a/", title: "Hộp", kind: "internal", reason: "Xem thêm loại hộp.",
      }],
      note: "",
    });
    expect(got.suggestions[0].url).toBe("https://hupuna.com/a/");
    expect(LinkSuggestionsSchema.parse({ suggestions: [], note: "Không có trang để link" }).note).toBe("Không có trang để link");
  });
});

describe("draft links", () => {
  const draft = { title: "t", meta: "m", slug: "s", focusKeyword: "k", secondary: {}, intro: "i", sections: [{ heading: "h", level: 2, text: "x" }] };
  it("preserves the mock generation marker", () => {
    expect(DraftDocSchema.parse({ draft, faq: [], incomplete: [], generationMode: "mock" }).generationMode).toBe("mock");
  });
  it("defaults to no links so older drafts and checks still parse", () => {
    expect(DraftDocSchema.parse({ draft, faq: [], incomplete: [], autoFixed: null }).links).toEqual([]);
    expect(ArticleCheckRequestSchema.parse({ draft }).links).toEqual([]);
  });
  it("keeps a link with its section, anchor, url and kind", () => {
    const link = { sectionIndex: -1, anchor: "hộp carton", url: "https://x.vn/a/", kind: "internal" };
    expect(DraftDocSchema.parse({ draft, faq: [], incomplete: [], links: [link] }).links).toEqual([link]);
  });
  it("rejects a link with an unknown kind", () => {
    const bad = { sectionIndex: 0, anchor: "a", url: "u", kind: "other" };
    expect(DraftDocSchema.safeParse({ draft, faq: [], incomplete: [], links: [bad] }).success).toBe(false);
  });
});

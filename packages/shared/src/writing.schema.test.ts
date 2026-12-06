import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ArticleCreateSchema, ArticleDetailSchema, DraftAiEditSchema, WritingStyleSchema } from "./writing.schema";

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
});

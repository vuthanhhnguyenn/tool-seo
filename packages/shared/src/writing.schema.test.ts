import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { ArticleCreateSchema, ArticleDetailSchema, DraftAiEditSchema } from "./writing.schema";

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
});

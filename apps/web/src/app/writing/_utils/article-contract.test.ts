import { describe, expect, it } from "vitest";
import { ARTICLE_TYPES, ArticleDetailSchema, parseArticleCreate, WritingSummarySchema } from "./article-contract";

describe("writing contract bridge", () => {
  it("keeps research mode independent of article type", () => {
    for (const { value: pageType } of ARTICLE_TYPES) {
      for (const researchMode of [false, true]) {
        const result = parseArticleCreate({ focusKeyword: "  màng PE  ", groupId: 0, pageType }, researchMode);
        expect(result.success).toBe(true);
        if (result.success) expect(result.data).toMatchObject({ focusKeyword: "màng PE", pageType, researchMode });
      }
    }
  });

  it("preserves create validation", () => {
    expect(parseArticleCreate({ focusKeyword: "", groupId: 1 }, false).success).toBe(false);
    expect(parseArticleCreate({ focusKeyword: "pe", groupId: 1, facts: "a".repeat(2001) }, false).success).toBe(false);
  });

  it("retains unfamiliar status labels so they can appear as gray badges", () => {
    expect(WritingSummarySchema.parse({
      id: 1, focusKeyword: "pe", status: "archived", title: null, updatedAt: "2026-12-12",
    }).status).toBe("archived");
    expect(ArticleDetailSchema.safeParse({ id: 1 }).success).toBe(false);
  });
});

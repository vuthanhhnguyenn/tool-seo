import { describe, expect, it } from "vitest";
import { ArticleCreateSchema, ClaudeSendSchema } from "@seo/shared";
import { toRequest } from "./claude-writing";

describe("toRequest", () => {
  it("sends every choice of the form to the owner's Claude", () => {
    const article = ArticleCreateSchema.parse({
      focusKeyword: "túi giấy",
      secondaryKeywords: ["túi giấy kraft"],
      groupId: 7,
      intents: ["commercial"],
      questions: ["In logo được không?"],
      pageType: "rewrite",
      sourceUrl: "https://hupuna.com/tui-giay",
      style: { targetWords: 1500, h2Count: 5 },
    });
    const sent = ClaudeSendSchema.parse(toRequest(article, "opus"));
    expect(sent).toMatchObject({
      mode: "write",
      model: "opus",
      save: true,
      brief: { keyword: "túi giấy", words: 1500, groupId: 7, pageType: "blog", sourceUrl: "https://hupuna.com/tui-giay", questions: ["In logo được không?"], intents: ["commercial"] },
    });
  });
});

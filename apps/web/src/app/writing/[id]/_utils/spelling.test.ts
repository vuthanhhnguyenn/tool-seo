import { suggestSpelling } from "@seo/shared";
import { expect, it } from "vitest";
import { articleTexts } from "./spelling";

it("does not let a mistyped keyword vouch for itself", () => {
  const detail = {
    focusKeyword: "Phần mền gộp zalo",
    outline: null,
    draft: { draft: {
      title: "Phần mềm gộp Zalo", h1: "Phần mềm gộp Zalo", meta: "Phần mềm gộp Zalo gom tin", intro: "Phần mền gộp zalo là phần mềm chung.",
      sections: [{ heading: "Phần mềm là gì", level: 2, text: "Phần mền  gộp Zalo giúp shop." }],
    } },
  } as unknown as Parameters<typeof articleTexts>[0];
  expect(suggestSpelling(detail.focusKeyword, articleTexts(detail))).toBe("Phần mềm gộp zalo");
});

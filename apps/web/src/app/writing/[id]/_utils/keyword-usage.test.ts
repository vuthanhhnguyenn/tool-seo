import type { DraftDoc } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { keywordUsage } from "./keyword-usage";

const doc = {
  draft: { intro: "Màng PE quấn pallet giữ hàng.", sections: [{ text: "Lõi phi 52 cho quấn tay." }, { text: "Màng pe đen che sáng. Màng PE dày hơn." }] },
  faq: [{ question: "Lõi phi 76 là gì?", answer: "Dùng cho máy." }],
} as unknown as DraftDoc;

describe("keywordUsage", () => {
  const rows = keywordUsage(doc, "màng PE", [{ secondary: ["lõi phi 52"], terms: ["lõi phi 76"] }, { secondary: ["màng pe đen", "màng pe quấn pallet"] }], ["bọc hàng"]);
  const row = (k: string) => rows.find((r) => r.keyword === k);

  it("counts uses ignoring case and accents, across intro, sections and FAQ", () => {
    expect(row("màng PE")?.count).toBe(3);
    expect(row("lõi phi 76")?.count).toBe(1);
  });
  it("jumps to the first block that uses it, intro as -1", () => {
    expect(row("màng pe quấn pallet")).toMatchObject({ count: 1, part: -1 });
    expect(row("màng pe đen")).toMatchObject({ count: 1, part: 1 });
  });
  it("sends an unused keyword to the section it was given to, and a FAQ-only use to that section too", () => {
    expect(row("bọc hàng")).toMatchObject({ count: 0, part: null });
    expect(row("lõi phi 76")?.part).toBe(0);
  });
  it("orders main, secondary, terms, long-tail and drops duplicates", () => {
    expect(rows.map((r) => r.kind)).toEqual(["main", "secondary", "secondary", "secondary", "term", "longTail"]);
  });
});

import type { KeywordSet } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { addKeyword, removeKeyword } from "./keyword-set";

const original = (): KeywordSet => ({
  longTail: [{ keyword: "thùng carton 5 lớp", source: "paa", volume: 320 }],
  lsi: [{ keyword: "sóng B", source: "competitor", volume: null }],
  semantic: [{ keyword: "định lượng giấy", source: "competitor", volume: null }],
});

describe("keyword set edits", () => {
  it("removes one keyword and leaves the other groups alone", () => {
    const set = original();
    const next = removeKeyword(set, "lsi", "sóng B");
    expect(next.lsi).toEqual([]);
    expect(next.longTail).toEqual(set.longTail);
    expect(next.semantic).toEqual(set.semantic);
    expect(set.lsi).toHaveLength(1);
  });

  it("adds a user keyword to the chosen group only", () => {
    const set = original();
    const next = addKeyword(set, "longTail", "  thùng carton chuyển nhà  ");
    expect(next.longTail).toEqual([
      ...set.longTail,
      { keyword: "thùng carton chuyển nhà", source: "user", volume: null },
    ]);
    expect(next.lsi).toEqual(set.lsi);
    expect(next.semantic).toEqual(set.semantic);
    expect(set.longTail).toHaveLength(1);
  });

  it("ignores a duplicate written without diacritics in any group", () => {
    const set = original();
    expect(addKeyword(set, "lsi", "Thung Carton 5 Lop")).toBe(set);
    expect(addKeyword(set, "lsi", "song b")).toBe(set);
  });

  it("ignores an empty keyword", () => {
    const set = original();
    expect(addKeyword(set, "semantic", "   ")).toBe(set);
  });

  it("stops at the cap of the group", () => {
    const full: KeywordSet = {
      longTail: Array.from({ length: 15 }, (_, i) => ({ keyword: `từ khóa dài ${i}`, source: "paa" as const, volume: null })),
      lsi: [],
      semantic: [],
    };
    expect(addKeyword(full, "longTail", "một từ mới")).toBe(full);
  });
});

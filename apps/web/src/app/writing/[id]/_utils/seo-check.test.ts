import type { DraftDoc } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { seoCheck } from "./seo-check";

const words = (n: number) => Array.from({ length: n }, (_, i) => `từ${i}`).join(" ");

const doc = (over: Partial<DraftDoc["draft"]> = {}): DraftDoc => ({
  draft: {
    title: "Thùng carton giá rẻ cho shop online: cách chọn đúng cỡ",
    meta: `Chọn thùng carton theo cỡ và số lớp ${"a".repeat(90)}`,
    slug: "thung-carton",
    focusKeyword: "Thùng Carton",
    secondary: {},
    intro: `Thùng carton dùng để đóng hàng. ${words(60)}`,
    sections: [
      { heading: "A", level: 2, text: words(60), sourceIds: [] },
      { heading: "B", level: 3, text: `${words(60)}\n\nBạn chọn thùng carton theo hàng.`, sourceIds: [] },
    ],
    claims: [],
    ...over,
  },
  faq: [],
  incomplete: [],
});
const failed = (d: DraftDoc) => seoCheck(d, d.draft.focusKeyword).filter((c) => !c.ok).map((c) => c.id);

describe("seoCheck", () => {
  it("passes a well formed article", () => {
    expect(failed(doc())).toEqual([]);
  });
  it("finds a short title and a title not led by the keyword", () => {
    expect(failed(doc({ title: "Thùng carton giá rẻ cho shop online: cách chọn đ" }))).toEqual(["title-length"]);
    expect(failed(doc({ title: "Hướng dẫn chọn thùng carton giá rẻ cho shop online nhỏ" }))).toEqual(["title-start"]);
  });
  it("ignores case and accents when looking for the keyword", () => {
    expect(failed(doc({ focusKeyword: "thung carton" }))).toEqual([]);
  });
  it("finds a meta without the keyword", () => {
    expect(failed(doc({ meta: "b".repeat(130) }))).toEqual(["meta-keyword"]);
  });
  it("flags a keyword repeated too often", () => {
    const stuffed = doc({ intro: `Thùng carton ${"thùng carton ".repeat(6)}${words(50)}` });
    expect(failed(stuffed)).toEqual(["density"]);
  });
  it("asks for the keyword in the first and last paragraph and for a single H1", () => {
    expect(failed(doc({ intro: `${words(60)}\n\nThùng carton ở đoạn hai.` }))).toEqual(["intro-keyword"]);
    const sections = [{ heading: "A", level: 3 as const, text: `# Tiêu đề\n\nThùng carton thùng carton. ${words(200)}`, sourceIds: [] }];
    expect(failed(doc({ sections }))).toEqual(["one-h1", "heading-order"]);
  });
});

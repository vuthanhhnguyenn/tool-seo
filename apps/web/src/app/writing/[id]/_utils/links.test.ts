import type { DraftLink, LinkSuggestion } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { acceptSuggestion, isStale, removeLink, textsOf } from "./links";

const link = (anchor: string, url: string, sectionIndex = 0): DraftLink => ({ sectionIndex, anchor, url, kind: "internal" });
const suggestion = (anchor: string, url: string): LinkSuggestion => ({
  sectionIndex: 0, targetId: "post:1", anchor, quote: anchor, start: 0, end: anchor.length,
  versionId: 1, url, title: "Trang", kind: "internal", reason: "Xem thêm.",
});
const doc = { draft: { intro: "Mở bài hộp carton.", sections: [{ text: "Hộp 5 lớp chắc." }, { text: "Báo giá." }] } };

describe("links", () => {
  it("reads the text of the intro (-1) and every section", () => {
    expect(textsOf(doc)).toEqual({ [-1]: "Mở bài hộp carton.", 0: "Hộp 5 lớp chắc.", 1: "Báo giá." });
  });
  it("tells when the anchor is gone from its section", () => {
    const texts = textsOf(doc);
    expect(isStale(link("Hộp 5 lớp", "u"), texts)).toBe(false);
    expect(isStale(link("Hộp 5 lớp", "u", 1), texts)).toBe(true);
    expect(isStale(link("hộp carton", "u", -1), texts)).toBe(false);
    expect(isStale(link("x", "u", 7), texts)).toBe(true);
    expect(isStale(link("Hộp", "u"), { 0: "Hộp ở đây. Hộp ở đó." })).toBe(true);
  });
  it("adds an accepted suggestion once per url", () => {
    const one = acceptSuggestion([], suggestion("Hộp 5 lớp", "https://x.vn/a/"));
    expect(one[0]).toMatchObject({ targetId: "post:1", anchor: "Hộp 5 lớp", start: 0, end: 9, versionId: 1 });
    expect(acceptSuggestion(one, suggestion("chắc", "https://x.vn/a/"))).toBe(one);
  });
  it("removes a link by position and keeps the order of the rest", () => {
    const all = [link("a b", "1"), link("c d", "2"), link("e f", "3")];
    expect(removeLink(all, 1).map((l) => l.url)).toEqual(["1", "3"]);
  });
});

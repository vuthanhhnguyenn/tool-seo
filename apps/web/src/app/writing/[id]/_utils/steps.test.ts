import { describe, expect, it } from "vitest";
import { articleSteps, draftStats, writeProgress } from "./steps";

describe("articleSteps", () => {
  it("goes from the outline to writing to reading to approved", () => {
    expect(articleSteps({ hasDraft: false, writing: false, approved: false })).toEqual(["active", "todo", "todo"]);
    expect(articleSteps({ hasDraft: false, writing: true, approved: false })).toEqual(["done", "active", "todo"]);
    expect(articleSteps({ hasDraft: true, writing: false, approved: false })).toEqual(["done", "done", "active"]);
    expect(articleSteps({ hasDraft: true, writing: false, approved: true })).toEqual(["done", "done", "done"]);
  });
});

describe("draftStats", () => {
  it("counts words across the intro and sections, plus sections and FAQ items", () => {
    expect(draftStats({ draft: { intro: "một hai", sections: [{ text: "ba bốn năm" }, { text: "" }] }, faq: [{}, {}] })).toEqual({ words: 5, sections: 2, faq: 2 });
  });
  it("does not count table pipes and dashes as words", () => {
    expect(draftStats({ draft: { intro: "| Loại | Lõi |\n|---|---|\n| tay | 52 |", sections: [] }, faq: [] })?.words).toBe(4);
  });

  it("is null without a draft", () => {
    expect(draftStats(null)).toBeNull();
  });
});

describe("writeProgress", () => {
  it("shows the cluster and the share already finished", () => {
    expect(writeProgress({ message: "Đang viết cụm 2/4", cluster: 2, clusters: 4 })).toEqual({ label: "Đang viết cụm 2/4", percent: 25 });
  });
  it("is full while rules and the edit pass run", () => {
    expect(writeProgress({ message: "AI đang biên tập cả bài" })).toEqual({ label: "AI đang biên tập cả bài", percent: 100 });
  });
  it("ignores other status lines", () => {
    expect(writeProgress({ message: "Đã xong 1/3 phần" })).toBeNull();
  });
});

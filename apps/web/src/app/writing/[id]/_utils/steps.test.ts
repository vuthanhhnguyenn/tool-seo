import { describe, expect, it } from "vitest";
import { articleSteps, draftStats, writeProgress } from "./steps";

const base = { tab: "outline" as const, hasDraft: false, outlineApproved: false, blockers: 0, approved: false };
const states = (input: Parameters<typeof articleSteps>[0]) => articleSteps(input).map((s) => s.state);

describe("articleSteps", () => {
  it("a new article has only the outline open", () => {
    expect(states(base)).toEqual(["active", "todo", "todo", "todo"]);
    expect(articleSteps(base).map((s) => s.enabled)).toEqual([true, false, false, false]);
  });

  it("marks the outline done once a draft exists and opens the later steps", () => {
    const steps = articleSteps({ ...base, tab: "draft", hasDraft: true, blockers: 2 });
    expect(steps.map((s) => s.state)).toEqual(["done", "active", "todo", "todo"]);
    expect(steps.every((s) => s.enabled)).toBe(true);
  });

  it("the check step is done only when no blocking finding is open", () => {
    expect(states({ ...base, tab: "draft", hasDraft: true, blockers: 0 })[2]).toBe("done");
    expect(states({ ...base, tab: "draft", hasDraft: true, blockers: 1 })[2]).toBe("todo");
  });

  it("the export tab is the last step and an approved article has every step done but the one open", () => {
    expect(states({ ...base, tab: "export", hasDraft: true, approved: true })).toEqual(["done", "done", "done", "active"]);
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

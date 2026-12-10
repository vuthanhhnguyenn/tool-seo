import { describe, expect, it } from "vitest";
import { articleSteps, draftStats } from "./steps";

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

  it("is null without a draft", () => {
    expect(draftStats(null)).toBeNull();
  });
});

import type { OutlineDoc } from "@seo/shared";
import { describe, expect, it } from "vitest";
import {
  addFaq,
  addMustCover,
  addSection,
  addTerm,
  duplicateSection,
  moveSection,
  removeFaq,
  removeMustCover,
  removeSection,
  removeTerm,
  setLevel,
  setTitle,
  updateSection,
} from "./outline-ops";

const section = (heading: string, level: 2 | 3 = 2) => ({ heading, level, angle: "g", mustCover: [], secondary: [], terms: [], needsData: [], targetWords: 200 });
const doc = (...levels: [string, 2 | 3][]): OutlineDoc => ({
  outline: { titles: ["a", "b", "c"], meta: "m", slug: "s", focusKeyword: "k", reader: "", articleGoal: "", entities: [], sections: levels.map(([h, l]) => section(h, l)), faq: ["q"] },
  chosenTitle: 0,
  brief: {
    intent: "commercial",
    intents: ["commercial"],
    intentLayout: "blocks",
    pageType: "blog",
    requiredIdeas: [],
    paa: [],
    secondaryKeywords: [],
    competitorWordCounts: [],
    usedFocusKeywords: [],
    lockedHeadings: [],
    hasContactChannel: false,
    keywordSet: { longTail: [], lsi: [], semantic: [] },
    competitorHeadings: [],
    facts: "",
    references: [],
  },
});
const shape = (d: OutlineDoc) => d.outline.sections.map((s) => `${s.heading}${s.level}`).join(" ");
const base = doc(["A", 2], ["B", 3], ["C", 2]);

describe("outline operations", () => {
  it("moves a section without losing or doubling any, and never mutates", () => {
    expect(shape(moveSection(base, 2, 0))).toBe("C2 A2 B3");
    expect(shape(base)).toBe("A2 B3 C2");
    expect(shape(moveSection(base, 1, 0))).toBe("B2 A2 C2");
    expect(shape(moveSection(base, 0, 9))).toBe("A2 B3 C2");
  });
  it("turns an H3 into an H2 when its only parent goes", () => {
    expect(shape(removeSection(base, 0))).toBe("B2 C2");
    expect(shape(removeSection(doc(["A", 2], ["B", 2], ["C", 3]), 1))).toBe("A2 C3");
  });
  it("adds after a position and duplicates right after the original", () => {
    expect(shape(addSection(base, 0, 3))).toBe("A2 Mục mới3 B3 C2");
    expect(shape(addSection(base, -1, 3))).toBe("Mục mới2 A2 B3 C2");
    expect(shape(duplicateSection(base, 1))).toBe("A2 B3 B3 C2");
  });
  it("refuses an H3 as the first section", () => {
    expect(setLevel(base, 0, 3)).toBe(base);
    expect(shape(setLevel(base, 2, 3))).toBe("A2 B3 C3");
  });
  it("edits a section, a title and the questions", () => {
    expect(updateSection(base, 1, { heading: "X" }).outline.sections[1].heading).toBe("X");
    const titled = setTitle(base, 2, "mới");
    expect([titled.chosenTitle, titled.outline.titles[2], base.outline.titles[2]]).toEqual([2, "mới", "c"]);
    expect(removeFaq(addFaq(base), 0).outline.faq).toEqual([""]);
  });
  it("adds and removes a mustCover chip without touching other sections", () => {
    const withIdea = addMustCover(base, 1, "  nêu độ dày  ");
    expect(withIdea.outline.sections[1].mustCover).toEqual(["nêu độ dày"]);
    expect(withIdea.outline.sections[0].mustCover).toEqual([]);
    expect(addMustCover(withIdea, 1, "nêu độ dày")).toBe(withIdea);
    expect(addMustCover(withIdea, 1, "   ")).toBe(withIdea);
    expect(removeMustCover(withIdea, 1, "nêu độ dày").outline.sections[1].mustCover).toEqual([]);
    expect(base.outline.sections[1].mustCover).toEqual([]);
  });
  it("adds and removes a terms chip without touching other sections", () => {
    const withTerm = addTerm(base, 2, "sóng B");
    expect(withTerm.outline.sections[2].terms).toEqual(["sóng B"]);
    expect(withTerm.outline.sections[1].terms).toEqual([]);
    expect(addTerm(withTerm, 2, "sóng B")).toBe(withTerm);
    expect(removeTerm(withTerm, 2, "sóng B").outline.sections[2].terms).toEqual([]);
    expect(base.outline.sections[2].terms).toEqual([]);
  });
});

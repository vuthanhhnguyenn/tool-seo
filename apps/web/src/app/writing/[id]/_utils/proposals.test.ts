import { describe, expect, it } from "vitest";
import { addProposal, dropProposal, paragraphRange, mergeFix, type FixProposal } from "./proposals";

const proposal = (before: string, text = "bản mới"): FixProposal => ({
  text,
  claims: [{ sentence: "câu", sourceId: "s1" }],
  findings: [{ ruleId: "R1", message: "lỗi", quote: before }],
  before,
});

describe("fix proposals", () => {
  it("merges paragraph fixes in reverse arrival order, preserving the untouched text", () => {
    const before = "😀 Một câu. Câu nữa.\n \nHai.\n\nBa.";
    const first = paragraphRange(before, 3, 6);
    const second = paragraphRange(before, before.indexOf("Hai"), before.indexOf("Hai") + 3);
    expect(before.slice(first.start, first.end)).toBe("😀 Một câu. Câu nữa.");
    const b = mergeFix(undefined, proposal(before, before.replace("Hai.", "Mục thứ hai.")), second);
    if (!b) throw new Error("Expected a proposal for the second paragraph");
    const both = mergeFix(b, proposal(before, before.replace("Một câu.", "Một.")), first);
    expect(both?.text).toBe("😀 Một. Câu nữa.\n \nMục thứ hai.\n\nBa.");
    expect(both?.findings).toHaveLength(2);
    expect(mergeFix(b, proposal(before, "đổi cả mục"), first)).toBeNull();
    expect(mergeFix(b, proposal(before, before), second)).toBeNull();
  });
  it("adding a proposal keeps the other sections", () => {
    const first = addProposal({}, 2, proposal("chữ cũ"), "chữ cũ");
    const both = addProposal(first, -1, proposal("sapo cũ", "sapo mới"), "sapo cũ");

    expect(Object.keys(both).sort()).toEqual(["-1", "2"]);
    expect(both[2]).toEqual(first[2]);
    expect(both[-1].text).toBe("sapo mới");
  });

  it("ignores a proposal when the section changed since the request", () => {
    const first = addProposal({}, 1, proposal("chữ cũ"), "chữ cũ");

    expect(addProposal(first, 2, proposal("chữ cũ"), "người dùng đã sửa")).toEqual(first);
    expect(addProposal(first, 1, proposal("chữ cũ"), "người dùng đã sửa")).toEqual(first);
  });

  it("dropping removes only that index", () => {
    const all = { ...addProposal({}, 0, proposal("a"), "a"), ...addProposal({}, 3, proposal("b"), "b") };

    expect(dropProposal(all, 0)).toEqual({ 3: all[3] });
  });
});

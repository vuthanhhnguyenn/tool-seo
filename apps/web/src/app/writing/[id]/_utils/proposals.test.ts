import { describe, expect, it } from "vitest";
import { addProposal, dropProposal, type FixProposal } from "./proposals";

const proposal = (before: string, text = "bản mới"): FixProposal => ({
  text,
  claims: [{ sentence: "câu", sourceId: "s1" }],
  findings: [{ ruleId: "R1", message: "lỗi", quote: before }],
  before,
});

describe("fix proposals", () => {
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

import { describe, expect, it } from "vitest";
import { toggleIntent } from "./intent-pick";

describe("toggleIntent", () => {
  it("adds a ticked intent at the end, keeping the order of ticking", () => {
    expect(toggleIntent(["commercial"], "transactional")).toEqual(["commercial", "transactional"]);
  });

  it("removes an unticked intent", () => {
    expect(toggleIntent(["commercial", "transactional"], "commercial")).toEqual(["transactional"]);
  });

  it("never unticks the last one", () => {
    expect(toggleIntent(["commercial"], "commercial")).toEqual(["commercial"]);
  });

  it("does not add a fourth", () => {
    const three = ["informational", "commercial", "transactional"] as const;
    expect(toggleIntent([...three], "navigational")).toEqual([...three]);
  });

  it("puts a re-ticked intent last", () => {
    expect(toggleIntent(toggleIntent(["commercial", "transactional"], "commercial"), "commercial")).toEqual(["transactional", "commercial"]);
  });
});

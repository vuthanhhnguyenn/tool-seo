import { describe, expect, it } from "vitest";
import { stepStates } from "./view";

describe("stepStates", () => {
  it("marks earlier steps done and the current one active", () => {
    expect(stepStates("awaiting_budget", false)).toEqual(["done", "done", "active", "todo"]);
    expect(stepStates("clustering", true)).toEqual(["done", "done", "done", "active"]);
  });

  it("marks everything done when the run is finished", () => {
    expect(stepStates("done", true)).toEqual(["done", "done", "done", "done"]);
  });

  it("does not claim steps a failed run never reached", () => {
    expect(stepStates("failed", false)).toEqual(["todo", "todo", "todo", "todo"]);
  });
});

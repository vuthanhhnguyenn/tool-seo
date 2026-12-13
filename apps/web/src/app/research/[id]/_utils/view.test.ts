import { describe, expect, it } from "vitest";
import { stepStates } from "./view";

describe("stepStates", () => {
  it("marks earlier steps done and the current one active", () => {
    expect(stepStates("filtering")).toEqual(["done", "active", "todo"]);
    expect(stepStates("awaiting_budget")).toEqual(["done", "done", "active"]);
  });

  it("marks everything done when the run is finished", () => {
    expect(stepStates("done")).toEqual(["done", "done", "done"]);
  });

  it("does not claim steps a failed run never reached", () => {
    expect(stepStates("failed")).toEqual(["todo", "todo", "todo"]);
  });
});

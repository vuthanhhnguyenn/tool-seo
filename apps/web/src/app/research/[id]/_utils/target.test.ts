import { describe, expect, it } from "vitest";
import { countUnmapped, targetLabel } from "./target";

describe("targetLabel", () => {
  it("labels each target kind", () => {
    expect(
      targetLabel({ kind: "existing", url: "https://example.com/a", title: "A", reason: "Khớp" }),
    ).toEqual({ tag: "Trang hiện có", tone: "ok" });
    expect(targetLabel({ kind: "new", title: "B", reason: "Chưa có" })).toEqual({
      tag: "Trang mới",
      tone: "new",
    });
    expect(targetLabel({ kind: "later", reason: "Chưa chắc" })).toEqual({ tag: "Để sau", tone: "later" });
    expect(targetLabel(null)).toEqual({ tag: "Chưa ghép trang", tone: "none" });
  });
});

describe("countUnmapped", () => {
  it("counts clusters without a target", () => {
    expect(
      countUnmapped([
        { target: null },
        {
          target: {
            ai: { kind: "new", title: "B", reason: "R" },
            edited: null,
            editedBy: null,
            editedAt: null,
          },
        },
      ]),
    ).toBe(1);
  });
});

import { describe, expect, it } from "vitest";
import { clampPosition, snapPosition } from "./position";

describe("assistant launcher positioning", () => {
  const viewport = { width: 400, height: 700 };

  it("keeps the button inside the viewport after dragging or resizing", () => {
    expect(clampPosition({ x: -50, y: 3000 }, viewport)).toEqual({ x: 12, y: 632 });
    expect(clampPosition({ x: 332, y: 632 }, { width: 320, height: 400 })).toEqual({ x: 252, y: 332 });
    expect(clampPosition({ x: 5, y: 40 }, { width: 60, height: 64 })).toEqual({ x: 2, y: 4 });
  });

  it("snaps the button to the nearer edge by its center", () => {
    expect(snapPosition({ x: 170, y: 300 }, viewport)).toEqual({ x: 12, y: 300 });
    expect(snapPosition({ x: 175, y: 300 }, viewport)).toEqual({ x: 332, y: 300 });
  });
});

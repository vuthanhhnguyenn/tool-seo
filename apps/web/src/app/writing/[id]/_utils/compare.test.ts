import { describe, expect, it, vi } from "vitest";
import { afterCompareSave, peerIndex, readingAnchor, restoredScrollTop } from "./compare";

describe("comparison", () => {
  it("keeps the reader on the matching H2 when the other version reorders sections", () => {
    expect(peerIndex(["b", "a"], "a")).toBe(1);
    expect(peerIndex([], "a")).toBe(-1);
    expect(peerIndex(["b", "c"], "a")).toBe(-1);
  });

  it("restores the same section offset below the sticky toolbar after reordering", () => {
    const anchor = readingAnchor([
      { sectionId: "a", top: -180 },
      { sectionId: "b", top: 420 },
    ], 56);
    expect(anchor).toEqual({ sectionId: "a", offset: -236 });
    expect(restoredScrollTop([{ sectionId: "b", top: 64 }, { sectionId: "a", top: 744 }], anchor!, 56, 100)).toBe(1024);
    expect(restoredScrollTop([{ sectionId: "b", top: 64 }], anchor!, 56, 100)).toBeNull();
    expect(readingAnchor([], 56)).toBeNull();
  });
  it("holds the current view and selection when saving fails", async () => {
    const flush = vi.fn().mockResolvedValue(false);
    const open = vi.fn();
    const select = vi.fn();
    await expect(afterCompareSave(flush, open)).resolves.toBe(false);
    await expect(afterCompareSave(flush, select)).resolves.toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("waits for a successful save before switching", async () => {
    const steps: string[] = [];
    const switched = await afterCompareSave(async () => {
      await Promise.resolve();
      steps.push("saved");
      return true;
    }, () => { steps.push("opened"); });
    expect(switched).toBe(true);
    expect(steps).toEqual(["saved", "opened"]);
  });
});

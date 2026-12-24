import { describe, expect, it } from "vitest";
import { groupSteps, startedRuns, stepsSummary } from "./steps";
import type { ClaudeStep } from "@seo/shared";

const step = (title: string, more: Partial<ClaudeStep> = {}): ClaudeStep => ({ title, ok: true, ...more });

describe("steps of an answer", () => {
  it("joins repeats that follow each other", () => {
    const steps = [step("Xem lượt", { ms: 1000 }), step("Xem lượt", { ms: 500 }), step("Xem tiến độ"), step("Xem lượt", { detail: "45%" })];
    expect(groupSteps(steps).map((s) => [s.title, s.times, s.ms])).toEqual([["Xem lượt", 2, 1500], ["Xem tiến độ", 1, undefined], ["Xem lượt", 1, undefined]]);
  });

  it("counts what was done, not what was said", () => {
    expect(stepsSummary([step("Để tôi xem", { kind: "note" }), step("Xem lượt"), step("Sửa", { ok: false })], 72_000)).toBe(
      "Đã làm 2 bước trong 1 phút 12 giây, 1 bước không làm được",
    );
    expect(stepsSummary([step("Xem lượt")])).toBe("Đã làm 1 bước");
  });

  it("follows each run once", () => {
    const run = { type: "competitors" as const, id: 9 };
    expect(startedRuns([step("a", { run: { ...run, jobId: "1" } }), step("b"), step("c", { run: { ...run, jobId: "2" } })])).toEqual([{ ...run, jobId: "2" }]);
  });
});

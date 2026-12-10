import { describe, expect, it } from "vitest";
import { countByPart, overviewMetrics } from "./overview";

const item = (ok: boolean) => ({ id: "x", label: "x", ok, detail: "" });
const report = (levels: ("H" | "W")[]) => ({ ruleSetVersion: "v", passed: false, findings: levels.map((level, i) => ({ ruleId: `R${i}`, level, message: "m" })) });

describe("overviewMetrics", () => {
  it("counts passed onpage checks, blockers and advice", () => {
    const m = overviewMetrics({ items: [item(true), item(false), item(true)], report: report(["H", "W", "W"]), skips: [], words: 1000, plannedWords: 1000 });
    expect([m.passed, m.total, m.blockers, m.advice]).toEqual([2, 3, 1, 2]);
  });

  it("a finding the user passed is no longer a blocker", () => {
    const m = overviewMetrics({ items: [], report: report(["H"]), skips: [{ ruleId: "R0", quote: null, reason: "đã xem xong" }], words: 0, plannedWords: 0 });
    expect(m.blockers).toBe(0);
  });

  it("words within 20% of the plan are on target", () => {
    const tone = (words: number) => overviewMetrics({ items: [], report: null, skips: [], words, plannedWords: 1000 }).wordsTone;
    expect([tone(850), tone(1200), tone(1201), tone(700)]).toEqual(["ok", "ok", "off", "off"]);
  });
});


describe("countByPart", () => {
  it("attributes a quoted finding to the part that holds the quote and ignores the rest", () => {
    const quoted = { ruleId: "R", level: "H" as const, message: "m", quote: "câu lặp" };
    const rep = { ruleSetVersion: "v", passed: false, findings: [quoted, { ...quoted, level: "W" as const }, { ...quoted, quote: "không có ở đâu" }, { ruleId: "R", level: "H" as const, message: "m" }] };
    expect(countByPart(rep, { [-1]: "mở bài", 0: "có câu lặp ở đây" })).toEqual({ 0: { blockers: 1, advice: 1 } });
  });
});

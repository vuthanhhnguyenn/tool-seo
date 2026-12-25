import { expect, it } from "vitest";
import { applyRunEvent, newRun, runPercent, type WriteRun } from "./write-run";

const play = (events: [string, unknown][], from: WriteRun = newRun(false)) => events.reduce((run, [name, data]) => applyRunEvent(run, name, data), from);

it("goes through outline, writing and checks", () => {
  const outline = play([["status", { message: "AI đang lập dàn ý" }], ["status", { message: "Đang chấm rule" }]]);
  expect(outline.phase).toBe(0);
  expect(runPercent(outline)).toBeUndefined();

  const writing = play([["outline", { title: "Bài", sections: [{ heading: "Một", level: 2 }] }], ["section_start", { index: 0 }],
    ["delta", { index: 0, text: "Xin " }], ["delta", { index: 0, text: "chào" }], ["section_end", { index: 0, complete: true }]], outline);
  expect(writing).toMatchObject({ phase: 1, title: "Bài", parts: { 0: { text: "Xin chào", state: "done" } } });
  expect(runPercent(writing)).toBe(58);

  const checks = play([["status", { message: "Đang chấm rule" }], ["status", { message: "Đang gợi ý ảnh và mô tả ảnh" }]], writing);
  expect(checks).toMatchObject({ phase: 2, message: "Đang gợi ý ảnh và mô tả ảnh" });
  expect(runPercent(checks)).toBe(92);
});

it("starts at the writing when the outline is there", () => {
  expect(newRun(true).phase).toBe(1);
});

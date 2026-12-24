import { describe, expect, it } from "vitest";
import { applyEvent, EMPTY_ANSWER } from "./live-answer";

describe("applyEvent", () => {
  it("adds text, and drops a remark made before using a tool", () => {
    let answer = applyEvent(EMPTY_ANSWER, { name: "delta", data: { text: "Để tôi tra." } });
    expect(answer).toMatchObject({ text: "Để tôi tra.", activity: null });
    answer = applyEvent(answer, { name: "activity", data: { label: "Đang tìm trên web", clear: true } });
    expect(answer).toMatchObject({ text: "", activity: "Đang tìm trên web" });
  });

  it("starts over from the snapshot after a reconnect instead of repeating text", () => {
    const answer = applyEvent({ ...EMPTY_ANSWER, text: "Một hai" }, { name: "snapshot", data: { text: "Một hai ba", activity: null, steps: [], ms: 5 } });
    expect(answer.text).toBe("Một hai ba");
  });

  it("changes a step in place when it ends", () => {
    const step = { id: "a", title: "Xem lượt", ok: true, running: true };
    let answer = applyEvent(EMPTY_ANSWER, { name: "step", data: step });
    answer = applyEvent(answer, { name: "step", data: { ...step, id: "b" } });
    answer = applyEvent(answer, { name: "step", data: { ...step, running: false, detail: "Lượt 52" } });
    expect(answer.steps.map((s) => [s.id, s.running, s.detail])).toEqual([["a", false, "Lượt 52"], ["b", true, undefined]]);
  });
});

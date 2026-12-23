import { describe, expect, it } from "vitest";
import { applyEvent, EMPTY_ANSWER } from "./live-answer";

describe("applyEvent", () => {
  it("adds text, and drops a remark made before using a tool", () => {
    let answer = applyEvent(EMPTY_ANSWER, { name: "delta", data: { text: "Để tôi tra." } });
    expect(answer).toEqual({ text: "Để tôi tra.", activity: null });
    answer = applyEvent(answer, { name: "activity", data: { label: "Đang tìm trên web", clear: true } });
    expect(answer).toEqual({ text: "", activity: "Đang tìm trên web" });
  });

  it("starts over from the snapshot after a reconnect instead of repeating text", () => {
    const answer = applyEvent({ text: "Một hai", activity: null }, { name: "snapshot", data: { text: "Một hai ba", activity: null } });
    expect(answer.text).toBe("Một hai ba");
  });
});

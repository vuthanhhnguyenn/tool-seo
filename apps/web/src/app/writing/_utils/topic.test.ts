import { describe, expect, it } from "vitest";
import { canApplyAutofill, fillUntouched, topicKey } from "./article-form";

describe("topicKey", () => {
  it("normalizes case, whitespace, and Unicode without removing layer counts", () => {
    expect(topicKey("  Thùng   3 lớp", "mua")).toBe(topicKey("thùng 3 lớp", "mua"));
    expect(topicKey("băng keo", "mua")).toBe(topicKey("băng keo", "mua"));
    expect(topicKey("3 lớp", "mua")).not.toBe(topicKey("5 lớp", "mua"));
  });

  it("keeps the same head keyword separate for different intents", () => {
    expect(topicKey("thùng carton", "mua")).not.toBe(topicKey("thùng carton", "informational"));
  });
});

describe("cluster handoff defaults", () => {
  it("keeps manual edits and existing P1 fields when a response arrives late", () => {
    const current = {
      clusterId: 12,
      focusKeyword: "từ khóa tôi sửa",
      secondaryText: "từ phụ tôi sửa",
      intents: ["commercial"],
      questions: ["câu hỏi đã nhập"],
      groupId: 36,
      pageType: "product",
      notes: "ghi chú đã nhập",
      competitorRunId: 41,
    };
    const incoming = {
      focusKeyword: "thùng carton 5 lớp",
      secondaryText: "thùng carton 3 lớp",
      intents: ["transactional"],
    };
    const dirty = new Set<keyof typeof current>(["focusKeyword", "secondaryText"]);

    expect(canApplyAutofill(0, 1, 12, 12)).toBe(false);
    expect(fillUntouched(current, incoming, dirty)).toEqual({
      ...current,
      intents: ["transactional"],
    });
  });
});

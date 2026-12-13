import { describe, expect, it } from "vitest";
import { markSegments } from "./inline-marks";

describe("markSegments", () => {
  it("cuts the text around marked quotes, in text order, and keeps every character", () => {
    const text = "Một câu dài. Câu hai [CẦN BỔ SUNG: giá] hết.";
    const out = markSegments(text, [
      { quote: "[CẦN BỔ SUNG: giá]", kind: "missing" },
      { quote: "Một câu dài.", kind: "advice" },
    ]);
    expect(out.map((s) => s.kind)).toEqual(["advice", null, "missing", null]);
    expect(out.map((s) => s.text).join("")).toBe(text);
  });
  it("drops a quote that overlaps a stronger one and ignores quotes not in the text", () => {
    const out = markSegments("Màng PE dày 20 micron.", [
      { quote: "Màng PE dày", kind: "advice" },
      { quote: "PE dày 20", kind: "block" },
      { quote: "không có", kind: "block" },
    ]);
    expect(out).toEqual([
      { text: "Màng ", kind: null },
      { text: "PE dày 20", kind: "block" },
      { text: " micron.", kind: null },
    ]);
  });
  it("returns the plain text when there is nothing to mark", () => {
    expect(markSegments("abc", [])).toEqual([{ text: "abc", kind: null }]);
  });
});

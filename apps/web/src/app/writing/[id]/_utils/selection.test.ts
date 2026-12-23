import { describe, expect, it } from "vitest";
import { changedText, hasFormatting, isComposing, menuPosition, readSelection, replacementFor, sourceSpan, spliceRange } from "./selection";

describe("selection", () => {
  it("captures the exact UTF-16 range, including spaces and line breaks", () => {
    expect(readSelection("😀 áo áo \n", 6, 10)).toEqual({
      text: "áo \n",
      span: { start: 6, end: 10 },
    });
    expect(spliceRange("😀 áo áo", 6, 8, "mới")).toBe("😀 áo mới");
  });

  it("ignores a collapsed range without treating a space as an empty selection", () => {
    expect(readSelection("a b", 1, 1)).toBeNull();
    expect(readSelection("a b", 1, 2)?.text).toBe(" ");
  });

  it("extracts the replacement only if the full proposal preserves both sides", () => {
    expect(replacementFor("áo áo!", "áo mới!", { start: 3, end: 5 })).toBe("mới");
    expect(replacementFor("áo áo!", "áo !", { start: 3, end: 5 })).toBe("");
    expect(replacementFor("áo áo!", "mới áo!", { start: 3, end: 5 })).toBeNull();
  });

  it("blocks the IME confirmation key and allows normal Enter", () => {
    expect(isComposing({ isComposing: true, keyCode: 13 })).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 229 })).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 13 }, true)).toBe(true);
    expect(isComposing({ isComposing: false, keyCode: 13 })).toBe(false);
  });

  it("keeps whitespace changes and whole emoji in the diff", () => {
    expect(changedText("a  b", "a b")).toEqual({ before: " ", after: "" });
    expect(changedText("x😀 y", "x😃 y")).toEqual({ before: "😀", after: "😃" });
  });

  it("moves a multi-line selection near the top below its last line", () => {
    const viewport = { left: 12, top: 80, right: 332, bottom: 480 };
    expect(menuPosition(viewport, { left: 0, top: 86, bottom: 155 }, 300, 160))
      .toEqual({ left: 20, top: 163 });
    expect(menuPosition(viewport, { left: 300, top: 350, bottom: 380 }, 300, 160))
      .toEqual({ left: 24, top: 182 });
  });

  it("keeps the menu inside a visual viewport shortened by the keyboard", () => {
    const viewport = { left: 0, top: 40, right: 360, bottom: 220 };
    expect(menuPosition(viewport, { left: 20, top: 84, bottom: 160 }, 320, 164))
      .toEqual({ left: 20, top: 48 });
  });
});

describe("formatted view", () => {
  const text = "Chọn **hai loại** cho kho.\n\n| Loại | Dày |\n|---|---|\n| Tay | 17 micron |\n\n- Một ý\n- Hai ý";
  it("finds selected words in the Markdown behind them", () => {
    const at = (chosen: string) => {
      const span = sourceSpan(text, chosen);
      return span && text.slice(span.start, span.end);
    };
    expect(at("Chọn hai loại cho")).toBe("Chọn **hai loại** cho");
    expect(at("Dày\nTay\t17 micron")).toBe("Dày |\n|---|---|\n| Tay | 17 micron");
    expect(at("Một ý\nHai")).toBe("Một ý\n- Hai");
    expect(at("ý")).toBeNull();
    expect(at("không có")).toBeNull();
  });
  it("leaves plain paragraphs as they are", () => {
    expect(hasFormatting(text)).toBe(true);
    expect(hasFormatting("Đoạn thường, 5 * 3.\n\nĐoạn hai - vẫn thường.")).toBe(false);
  });
});

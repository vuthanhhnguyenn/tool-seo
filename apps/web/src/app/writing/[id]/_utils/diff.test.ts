import { describe, expect, it } from "vitest";
import { wordDiff } from "./diff";

describe("wordDiff", () => {
  it("marks only the words that changed", () => {
    expect(wordDiff("a b c", "a x c")).toEqual([
      { kind: "same", text: "a" },
      { kind: "del", text: "b" },
      { kind: "add", text: "x" },
      { kind: "same", text: "c" },
    ]);
  });
  it("joins neighbouring words and keeps line breaks", () => {
    expect(wordDiff("một hai\nba", "một hai\nbốn năm")).toEqual([
      { kind: "same", text: "một hai \n" },
      { kind: "del", text: "ba" },
      { kind: "add", text: "bốn năm" },
    ]);
  });
  it("gives up on very long texts", () => {
    const long = "a ".repeat(4001);
    expect(wordDiff(long, "b")).toEqual([
      { kind: "del", text: long },
      { kind: "add", text: "b" },
    ]);
  });
});

import { describe, expect, it } from "vitest";
import { readingLayout } from "./layout";

describe("readingLayout", () => {
  it.each([
    [320, false, false],
    [390, false, false],
    [683, false, false],
    [768, false, false],
    [1023, false, false],
    [1024, false, true],
    [1279, false, true],
    [1280, true, true],
    [1920, true, true],
  ])("uses the available writing width of %i CSS pixels", (width, toc, rail) => {
    expect(readingLayout(width, true)).toEqual({ toc, rail });
  });

  it("gives the article the review column when no findings need attention", () => {
    expect(readingLayout(1366, false)).toEqual({ toc: true, rail: false });
  });
});

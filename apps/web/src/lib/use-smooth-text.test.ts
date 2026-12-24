import { describe, expect, it } from "vitest";
import { reveal } from "./use-smooth-text";

describe("reveal", () => {
  it("reaches the whole text in about a second, faster when more is waiting", () => {
    const target = "a".repeat(5000);
    expect(reveal("", target, 33).length).toBeGreaterThan(reveal("", target.slice(0, 100), 33).length);
    let shown = "";
    for (let i = 0; i < 60 && shown !== target; i++) shown = reveal(shown, target, 33);
    expect(shown).toBe(target);
  });

  it("starts over when the text was replaced", () => {
    expect(reveal("Để tôi tra", "", 33)).toBe("");
    expect(reveal("Để tôi tra", "Có, màng PE", 33)).toBe("Có, màng PE");
  });
});

import { describe, expect, it } from "vitest";
import { INTRO } from "./draft-stream";
import { seoItemTarget } from "./seo-target";

describe("seoItemTarget", () => {
  it("sends title, meta and H1 checks to the Google card", () => {
    for (const id of ["title-length", "title-start", "h1-keyword", "meta-length", "meta-keyword", "one-h1"]) expect(seoItemTarget(id, 5)).toBe("head");
  });

  it("sends the intro check to the intro and the ending check to the last section", () => {
    expect(seoItemTarget("intro-keyword", 5)).toBe(INTRO);
    expect(seoItemTarget("end-keyword", 5)).toBe(4);
    expect(seoItemTarget("heading-order", 5)).toBe(0);
  });

  it("gives no target to whole-article checks or an article without sections", () => {
    expect(seoItemTarget("density", 5)).toBeNull();
    expect(seoItemTarget("end-keyword", 0)).toBeNull();
  });
});

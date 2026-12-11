import { describe, expect, it } from "vitest";
import { googlePreview } from "./google-preview";

const host = "hupuna.com";

describe("googlePreview", () => {
  it("cuts a long title at 60 characters and adds an ellipsis", () => {
    const out = googlePreview({ title: "a".repeat(70), meta: "", slug: "x", host });
    expect(out.title).toBe(`${"a".repeat(59)}…`);
  });

  it("keeps a meta of 160 characters or fewer and cuts a longer one", () => {
    expect(googlePreview({ title: "t", meta: "b".repeat(160), slug: "x", host }).meta).toBe("b".repeat(160));
    expect(googlePreview({ title: "t", meta: "b".repeat(170), slug: "x", host }).meta).toBe(`${"b".repeat(159)}…`);
  });

  it("counts Vietnamese letters with marks as one character each", () => {
    const title = "ộ".repeat(60);
    expect(googlePreview({ title, meta: "", slug: "x", host }).title).toBe(title);
  });

  it("builds the address from the host and the slug, or just the host when the slug is empty", () => {
    expect(googlePreview({ title: "t", meta: "m", slug: "hop-carton", host }).url).toBe("hupuna.com › hop-carton");
    expect(googlePreview({ title: "t", meta: "m", slug: "", host }).url).toBe("hupuna.com");
  });
});

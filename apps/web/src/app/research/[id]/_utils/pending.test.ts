import { effective, type RunDetailDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { keywordId, withPending } from "./pending";

const editable = <T,>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });
const detail = {
  run: {} as RunDetailDto["run"],
  clusters: [],
  keywords: [1, 2].map((id) => ({ id, status: editable("new") })),
} as unknown as RunDetailDto;

describe("keywordId", () => {
  it("reads the id of a keyword edit path only", () => {
    expect(keywordId("research/keywords/42")).toBe(42);
    expect(keywordId("research/clusters/42")).toBeNull();
    expect(keywordId("research/keywords/42/x")).toBeNull();
  });
});

describe("withPending", () => {
  it("shows a pending status at once and leaves other keywords alone", () => {
    const shown = withPending(detail, { 2: { status: "drop" } });
    expect(shown.keywords.map((k) => effective(k.status))).toEqual(["new", "drop"]);
  });
  it("returns the same run when nothing is pending", () => {
    expect(withPending(detail, {})).toBe(detail);
  });
});

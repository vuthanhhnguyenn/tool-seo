import { describe, expect, it } from "vitest";
import { CatalogSummarySchema, catalogContentTotal } from "./catalog-summary";

describe("catalog summary", () => {
  it("parses the API response and totals posts plus pages", () => {
    const summary = CatalogSummarySchema.parse({ groups: 2, products: 7, posts: 11, pages: 3, syncedAt: null });
    expect(catalogContentTotal(summary)).toBe(14);
  });

  it("rejects malformed counts", () => {
    expect(CatalogSummarySchema.safeParse({ groups: 1, products: 2, posts: "3", pages: 4, syncedAt: null }).success).toBe(false);
  });
});

import { z } from "zod";

// TODO: Move this schema to packages/shared once the catalog contract is published there.
export const CatalogSummarySchema = z.object({
  groups: z.number(),
  products: z.number(),
  posts: z.number(),
  pages: z.number(),
  syncedAt: z.string().nullable(),
});

export type CatalogSummary = z.infer<typeof CatalogSummarySchema>;

export function catalogContentTotal(summary: Pick<CatalogSummary, "posts" | "pages">): number {
  return summary.posts + summary.pages;
}

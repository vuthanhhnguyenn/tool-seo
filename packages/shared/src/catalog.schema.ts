import { z } from "zod";

const list = z
  .array(z.string())
  .transform((xs) => xs.map((x) => x.trim()).filter(Boolean));

export const CompanyInfoSchema = z.object({
  brand: z.string().trim().min(1).default("Hupuna"),
  contact: z.string().trim().default(""),
  deliveryAreas: list.default([]),
  /** Price list, sizes and policies that every article may state; the only place besides the article's own facts. */
  facts: z.string().trim().max(6000).default(""),
  competitors: list.default([]),
});
export type CompanyInfo = z.infer<typeof CompanyInfoSchema>;

export const ProductGroupSchema = z.object({
  id: z.number(),
  parentId: z.number(),
  name: z.string(),
  count: z.number(),
});
export type ProductGroupDto = z.infer<typeof ProductGroupSchema>;

export const ProductSchema = z.object({
  id: z.number(),
  name: z.string(),
  url: z.string(),
  groupIds: z.array(z.number()),
  attributes: z.array(
    z.object({ name: z.string(), values: z.array(z.string()) }),
  ),
  description: z.string(),
});
export type ProductDto = z.infer<typeof ProductSchema>;

export const SyncResultSchema = z.object({
  products: z.number(),
  groups: z.number(),
  posts: z.number(),
});

/** The website's "Tất cả sản phẩm" is one category with part of the goods; the tool reads it as everything. */
export const isWholeCatalog = (groupName: string) => groupName.normalize("NFC").trim().toLowerCase() === "tất cả sản phẩm";

import { z } from "zod";

const list = z
  .array(z.string())
  .transform((xs) => xs.map((x) => x.trim()).filter(Boolean));

export const CompanyInfoSchema = z.object({
  brand: z.string().trim().min(1).default("Hupuna"),
  contact: z.string().trim().default(""),
  deliveryAreas: list.default([]),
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
  attributes: z.array(z.object({ name: z.string(), values: z.array(z.string()) })),
  description: z.string(),
});
export type ProductDto = z.infer<typeof ProductSchema>;

export const KeywordSourceSchema = z.enum(["seed", "ai", "paa", "related"]);
export type KeywordSource = z.infer<typeof KeywordSourceSchema>;

export const KeywordStatusSchema = z.enum(["new", "keep", "drop", "review"]);
export type KeywordStatus = z.infer<typeof KeywordStatusSchema>;

export const SerpStateSchema = z.enum(["none", "pending", "done", "failed"]);
export type SerpState = z.infer<typeof SerpStateSchema>;

export const RunStatusSchema = z.enum([
  "collecting",
  "filtering",
  "awaiting_budget",
  "searching",
  "clustering",
  "done",
  "failed",
]);
export type RunStatus = z.infer<typeof RunStatusSchema>;

export const CreateRunSchema = z.object({
  seeds: z.array(z.string().trim().min(1)).min(1).max(5),
  groupId: z.number().int(),
  auto: z.boolean().default(false),
});
export type CreateRun = z.infer<typeof CreateRunSchema>;

export const DropReasonSchema = z.enum([
  "khac_nganh",
  "ten_doi_thu",
  "khong_ban_san_pham_nay",
  "trung_bien_the",
  "luot_tim_thap",
  "y_dinh_khong_phuc_vu",
]);
export type DropReason = z.infer<typeof DropReasonSchema>;

export const IntentSchema = z.enum([
  "informational",
  "commercial",
  "transactional",
  "navigational",
]);
export type Intent = z.infer<typeof IntentSchema>;

export const KeywordEditSchema = z.object({
  status: KeywordStatusSchema.optional(),
  groupId: z.number().int().nullable().optional(),
  clusterId: z.number().int().nullable().optional(),
  reset: z.boolean().optional(),
});
export type KeywordEdit = z.infer<typeof KeywordEditSchema>;

export const ClusterEditSchema = z.object({
  name: z.string().trim().min(1).optional(),
  headKeywordId: z.number().int().optional(),
  intent: IntentSchema.optional(),
  reset: z.boolean().optional(),
});
export type ClusterEdit = z.infer<typeof ClusterEditSchema>;

export const SearchRequestSchema = z.object({
  lookups: z.number().int().min(0),
});

export const RerunSchema = z.object({
  step: z.enum(["filter", "cluster"]),
  confirm: z.boolean().default(false),
});

export const QuoteSchema = z.object({
  need: z.number(),
  cached: z.number(),
  credits: z.number(),
  cap: z.number(),
  waiting: z.number(),
  creditsLeft: z.number().nullable(),
});
export type Quote = z.infer<typeof QuoteSchema>;

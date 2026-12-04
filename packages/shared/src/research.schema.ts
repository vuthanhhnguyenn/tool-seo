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

const editable = <T extends z.ZodType>(value: T) =>
  z.object({
    ai: value,
    aiReason: z.string().optional(),
    edited: value.nullable(),
    editedBy: z.string().nullable(),
    editedAt: z.string().nullable(),
  });

export const RunSchema = z.object({
  id: z.number(),
  seeds: z.array(z.string()),
  groupId: z.number(),
  status: RunStatusSchema,
  budget: z.number(),
  auto: z.boolean(),
  notes: z.array(z.string()),
  error: z.string().nullable(),
  startedBy: z.string(),
  createdAt: z.string(),
});
export type RunDto = z.infer<typeof RunSchema>;

export const KeywordSchema = z.object({
  id: z.number(),
  text: z.string(),
  source: KeywordSourceSchema,
  status: editable(KeywordStatusSchema),
  groupId: editable(z.number().nullable()),
  clusterId: editable(z.number().nullable()),
  dropReason: z.string().nullable(),
  confidence: z.number().nullable(),
  reason: z.string().nullable(),
  volume: z.number().nullable(),
  serpState: SerpStateSchema,
});
export type KeywordDto = z.infer<typeof KeywordSchema>;

export const ClusterSchema = z.object({
  id: z.number(),
  name: editable(z.string()),
  headKeywordId: editable(z.number()),
  intent: editable(IntentSchema.nullable()),
  reason: z.string(),
  evidence: z.array(z.string()),
  ownPosition: z.number().nullable(),
  flagged: z.boolean(),
});
export type ClusterDto = z.infer<typeof ClusterSchema>;

export const RunDetailSchema = z.object({
  run: RunSchema,
  keywords: z.array(KeywordSchema),
  clusters: z.array(ClusterSchema),
});
export type RunDetailDto = z.infer<typeof RunDetailSchema>;

export const RunStartedSchema = z.object({
  jobId: z.string(),
  runId: z.number(),
});

export const SyncResultSchema = z.object({
  products: z.number(),
  groups: z.number(),
  posts: z.number(),
});

/** The CSV as base64. The default JSON body limit keeps it near 70 KB. */
export const VolumeUploadSchema = z.object({ file: z.string().min(1) });
export const VolumeResultSchema = z.object({ matched: z.number() });

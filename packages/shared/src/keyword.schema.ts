// Keyword research (steps 2-4).
import { z } from "zod";
import { IntentSchema } from "./handoff.schema";

export const KeywordSourceSchema = z.enum(["seed", "ads", "ai", "paa", "related", "suggest"]);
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
  newProduct: z.boolean().default(false),
  force: z.boolean().default(false),
});
export type CreateRun = z.infer<typeof CreateRunSchema>;

export const CreateRunResultSchema = z.union([
  z.object({ runId: z.number().int() }),
  z.object({ similarRunId: z.number().int(), similarCreatedAt: z.string() }),
]);
export type CreateRunResult = z.infer<typeof CreateRunResultSchema>;

export const DropReasonSchema = z.enum([
  "khac_nganh",
  "ten_doi_thu",
  "khong_ban_san_pham_nay",
  "trung_bien_the",
  "luot_tim_thap",
  "y_dinh_khong_phuc_vu",
  "sai_chinh_ta",
]);
export type DropReason = z.infer<typeof DropReasonSchema>;

export const KeywordEditSchema = z.object({
  status: KeywordStatusSchema.optional(),
  groupId: z.number().int().nullable().optional(),
  clusterId: z.number().int().nullable().optional(),
  location: z.string().trim().max(100, "Địa điểm tối đa 100 ký tự").optional(),
  reset: z.boolean().optional(),
});
export type KeywordEdit = z.infer<typeof KeywordEditSchema>;

/** Many keyword edits in one request, so keeping or dropping a selection is one round trip. */
export const KeywordEditsSchema = z.object({
  edits: z.array(KeywordEditSchema.extend({ id: z.number().int() })).min(1).max(500),
});
export type KeywordEdits = z.infer<typeof KeywordEditsSchema>;

export const ClusterEditSchema = z.object({
  name: z.string().trim().min(1).optional(),
  headKeywordId: z.number().int().optional(),
  intent: IntentSchema.optional(),
  reset: z.boolean().optional(),
});
export type ClusterEdit = z.infer<typeof ClusterEditSchema>;

export const ClusterTargetSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("existing"),
    url: z.string().url(),
    title: z.string(),
    reason: z.string().min(1),
  }),
  z.object({
    kind: z.literal("new"),
    title: z.string().min(1),
    reason: z.string().min(1),
  }),
  z.object({
    kind: z.literal("later"),
    reason: z.string().min(1),
  }),
]);
export type ClusterTarget = z.infer<typeof ClusterTargetSchema>;

export const RerunSchema = z.object({
  step: z.enum(["filter", "cluster"]),
  confirm: z.boolean().default(false),
});

const editable = <T extends z.ZodType>(value: T) =>
  z.object({
    ai: value,
    // Rows the AI has not reached yet are stored with aiReason null.
    aiReason: z.preprocess((v) => (v === null ? undefined : v), z.string().optional()),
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
  newProduct: z.boolean(),
  notes: z.array(z.string()),
  error: z.string().nullable(),
  startedBy: z.string(),
  createdAt: z.string(),
  progress: z.number(),
  progressLabel: z.string().nullable(),
  /** What the run has done since it was last started, oldest first. */
  log: z.array(z.object({ at: z.string(), label: z.string() })).default([]),
});
export type RunDto = z.infer<typeof RunSchema>;

export const KeywordSchema = z.object({
  id: z.number(),
  text: z.string(),
  source: KeywordSourceSchema,
  status: editable(KeywordStatusSchema),
  groupId: editable(z.number().nullable()),
  clusterId: editable(z.number().nullable()),
  /** `ai: null` = not grouped yet, `ai: ""` = read by AI and no location found. */
  location: editable(z.string().nullable()),
  dropReason: z.string().nullable(),
  confidence: z.number().nullable(),
  /** AI's relevance rating, absent on rows written before this field existed. */
  relevance: z.number().int().min(1).max(5).nullable().optional(),
  reason: z.string().nullable(),
  volume: z.number().nullable(),
  serpState: SerpStateSchema,
  /** Which suggestion sources showed this keyword. */
  seenIn: z.array(z.enum(["google", "ddg"])),
  /** The AI grouping was not sure this word belongs to its cluster. */
  doubtful: z.boolean(),
  /** What the AI filter would do with the word, also when it left the choice to the user. */
  suggestion: z.enum(["keep", "drop"]).nullable().default(null),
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
  target: editable(ClusterTargetSchema).nullable().default(null),
});
export type ClusterDto = z.infer<typeof ClusterSchema>;

export const MapRequestSchema = z.object({
  overwriteEdited: z.boolean().default(false),
});
export type MapRequest = z.infer<typeof MapRequestSchema>;

export const MapResultSchema = z.object({
  mapped: z.number(),
  skippedEdited: z.number(),
  lostEdits: z.number(),
});
export type MapResult = z.infer<typeof MapResultSchema>;

export const PatchClusterTargetSchema = z.object({
  target: ClusterTargetSchema.nullable(),
});
export type PatchClusterTarget = z.infer<typeof PatchClusterTargetSchema>;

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

/** The CSV as base64; the API accepts JSON bodies up to 4 MB. */
export const VolumeUploadSchema = z.object({ file: z.string().min(1) });
export const VolumeResultSchema = z.object({ matched: z.number() });

import { z } from "zod";
import { IntentSchema } from "./handoff.schema";
import { FindingSchema } from "./rules.schema";
import { WritingStyleSchema } from "./writing.schema";

/** Plugin "Trợ lý riêng": the owner talks to Claude Code installed on the API machine. */
export const ClaudeModeSchema = z.enum(["ask", "analyze", "write"]);
export type ClaudeMode = z.infer<typeof ClaudeModeSchema>;

/** Browsers and saved runs hold these ids, so the short ones stay even though each now means one version. */
export const ClaudeModelSchema = z.enum(["opus-5-6", "opus", "sonnet", "sonnet-5-5", "haiku"]);
export type ClaudeModel = z.infer<typeof ClaudeModelSchema>;
/** In the order the pickers show them. `cli` is what Claude Code gets. */
export const CLAUDE_MODELS: { id: ClaudeModel; cli: string; name: string; tag: string }[] = [
  { id: "opus-5-6", cli: "claude-opus-5-6", name: "Claude Opus 5.6", tag: "Mới nhất" },
  { id: "opus", cli: "claude-opus-5-5", name: "Claude Opus 5.5", tag: "Mặc định" },
  { id: "sonnet", cli: "claude-sonnet-5-6", name: "Claude Sonnet 5.6", tag: "Nhẹ hơn" },
  { id: "sonnet-5-5", cli: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", tag: "Bản trước" },
  { id: "haiku", cli: "claude-haiku-5-5", name: "Claude Haiku 5.5", tag: "Nhanh nhất" },
];
/** Used in every flow until the owner picks another. */
export const DEFAULT_CLAUDE_MODEL: ClaudeModel = "opus";

export const ClaudeStatusSchema = z.object({
  active: z.boolean(),
  installed: z.boolean(),
  version: z.string().nullable(),
  /** Signed in with a Claude account. An API key login does not count. */
  signedIn: z.boolean(),
  /** `token`: CLAUDE_CODE_OAUTH_TOKEN on the API machine. Claude only checks it when a question is asked. */
  method: z.enum(["login", "token"]).nullable(),
  account: z.string().nullable(),
  plan: z.string().nullable(),
  /** Why the plugin cannot answer yet, ready to show. Null when only `active` is missing. */
  problem: z.string().nullable(),
});
export type ClaudeStatus = z.infer<typeof ClaudeStatusSchema>;

export const CLAUDE_MAX_IMAGES = 5;
/** Five of these as base64 still fit in one request to Vercel, which stops at 4.5 MB. */
export const CLAUDE_IMAGE_BYTES = 600 * 1024;
export const CLAUDE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
export type ClaudeImageType = (typeof CLAUDE_IMAGE_TYPES)[number];
/** Pictures in base64, without the "data:" part. */
export const ClaudeImagesSchema = z.array(z.base64().min(1).max(Math.ceil(CLAUDE_IMAGE_BYTES / 3) * 4)).max(CLAUDE_MAX_IMAGES);

/** A finished run of the tool whose data Claude reads. */
export const ClaudeSourceSchema = z.object({
  type: z.enum(["keywords", "competitors"]),
  id: z.number().int().positive(),
});
export type ClaudeSource = z.infer<typeof ClaudeSourceSchema>;

export const ClaudeSourceItemSchema = ClaudeSourceSchema.extend({ label: z.string(), createdAt: z.string() });
export type ClaudeSourceItem = z.infer<typeof ClaudeSourceItemSchema>;

/** The articles a run suggests: one per keyword cluster, or the one topic of a competitor run. */
export const ClaudeSourceTopicSchema = z.object({
  name: z.string(),
  keyword: z.string(),
  secondary: z.array(z.string()),
  intent: IntentSchema.nullable(),
});
export type ClaudeSourceTopic = z.infer<typeof ClaudeSourceTopicSchema>;

export const ClaudeArticleBriefSchema = z.object({
  keyword: z.string().trim().min(1).max(200),
  secondary: z.array(z.string().trim().min(1).max(200)).max(30).default([]),
  pageType: z.enum(["blog", "product"]).default("blog"),
  words: z.number().int().min(500).max(4000).default(1200),
  /** The only source for prices, promises and claims about Hupuna. */
  facts: z.string().trim().max(4000).default(""),
  notes: z.string().trim().max(4000).default(""),
  /** The rest comes from the form "Viết bài mới"; `words` wins over `style.targetWords`. */
  intents: z.array(IntentSchema).max(3).default([]),
  questions: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  groupId: z.number().int().positive().nullable().default(null),
  style: WritingStyleSchema.optional(),
  /** An old page to write again. */
  sourceUrl: z.url({ protocol: /^https?$/ }).max(2000).nullable().default(null),
});
export type ClaudeArticleBrief = z.infer<typeof ClaudeArticleBriefSchema>;

export const ClaudeSendSchema = z
  .object({
    threadId: z.uuid().optional(),
    mode: ClaudeModeSchema,
    model: ClaudeModelSchema.default(DEFAULT_CLAUDE_MODEL),
    /** Lets Claude search the web and read public pages. */
    web: z.boolean().default(true),
    text: z.string().trim().max(60_000).default(""),
    brief: ClaudeArticleBriefSchema.optional(),
    source: ClaudeSourceSchema.optional(),
    images: ClaudeImagesSchema.default([]),
    /** Puts a finished article into "Bài viết" without waiting for the browser. */
    save: z.boolean().default(false),
  })
  .superRefine((value, ctx) => {
    if (value.mode === "write" && !value.brief)
      ctx.addIssue({ code: "custom", path: ["brief"], message: "Nhập từ khóa chính của bài" });
    if (value.mode !== "write" && value.text === "" && !(value.mode === "analyze" && value.source))
      ctx.addIssue({ code: "custom", path: ["text"], message: "Nhập nội dung cần hỏi" });
  });
export type ClaudeSend = z.input<typeof ClaudeSendSchema>;

/** A run Claude started that goes on in the background after the answer. */
export const ClaudeRunRefSchema = z.object({
  type: z.enum(["keywords", "competitors"]),
  id: z.number().int().positive(),
  jobId: z.string().optional(),
});
export type ClaudeRunRef = z.infer<typeof ClaudeRunRefSchema>;

/** One thing Claude did for an answer. `ok` is false when the tool refused or failed. */
export const ClaudeStepSchema = z.object({
  title: z.string(),
  ok: z.boolean(),
  /** What it was about or what came out, such as the run it read. */
  detail: z.string().optional(),
  /** `note`: a sentence Claude said between two steps. */
  kind: z.enum(["tool", "note"]).optional(),
  ms: z.number().optional(),
  run: ClaudeRunRefSchema.optional(),
});
export type ClaudeStep = z.infer<typeof ClaudeStepSchema>;

/** The same step while the answer is being written. */
export const ClaudeLiveStepSchema = ClaudeStepSchema.extend({ id: z.string(), running: z.boolean() });
export type ClaudeLiveStep = z.infer<typeof ClaudeLiveStepSchema>;
export const ClaudeRiskSchema = z.enum(["read", "write", "paid", "danger"]);
export type ClaudeRisk = z.infer<typeof ClaudeRiskSchema>;

/** What Claude needs from the owner before it can go on; the page shows it as buttons. */
export const ClaudeAskSchema = z.object({
  /** `confirm`: something that cannot be undone. `permission`: a function that is switched off. */
  kind: z.enum(["confirm", "permission"]),
  id: z.string(),
  title: z.string(),
  risk: ClaudeRiskSchema,
  /** What it would be done to, when that is known. */
  detail: z.string().optional(),
});
export type ClaudeAsk = z.infer<typeof ClaudeAskSchema>;

export const ClaudeMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["user", "assistant"]),
  mode: ClaudeModeSchema,
  text: z.string(),
  createdAt: z.string(),
  /** Set when the owner pressed stop: the text ends early. */
  stopped: z.boolean().optional(),
  error: z.string().optional(),
  /** Findings of the code rules, for a written article only. */
  findings: z.array(FindingSchema).optional(),
  keyword: z.string().optional(),
  /** The article in "Bài viết" this answer was saved as. */
  articleId: z.number().int().positive().optional(),
  /** What Claude did in the tool to answer. */
  steps: z.array(ClaudeStepSchema).optional(),
  /** How long the answer took. */
  ms: z.number().optional(),
  asks: z.array(ClaudeAskSchema).optional(),
  /** Ids of the pictures sent with a question; GET claude-cli/images/:id gives the file. */
  images: z.array(z.string()).optional(),
});
export type ClaudeMessage = z.infer<typeof ClaudeMessageSchema>;

export const ClaudeThreadSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  updatedAt: z.string(),
  running: z.boolean(),
});
export type ClaudeThreadSummary = z.infer<typeof ClaudeThreadSummarySchema>;

export const ClaudeThreadSchema = ClaudeThreadSummarySchema.extend({
  messages: z.array(ClaudeMessageSchema),
});
export type ClaudeThread = z.infer<typeof ClaudeThreadSchema>;

/** Events of GET claude-cli/threads/:id/stream. `snapshot` comes first, so a dropped connection can just reconnect. */
export const ClaudeStreamEventSchema = z.discriminatedUnion("name", [
  z.object({
    name: z.literal("snapshot"),
    data: z.object({
      text: z.string(),
      activity: z.string().nullable(),
      steps: z.array(ClaudeLiveStepSchema).default([]),
      /** Time since the question was sent. */
      ms: z.number().default(0),
    }),
  }),
  z.object({ name: z.literal("delta"), data: z.object({ text: z.string() }) }),
  /** What Claude is doing; the text so far was only a remark before using a tool. */
  z.object({ name: z.literal("activity"), data: z.object({ label: z.string(), clear: z.boolean() }) }),
  /** A step that started or changed: replaces the one with the same id. */
  z.object({ name: z.literal("step"), data: ClaudeLiveStepSchema }),
  /** The answer is saved: load the thread again. */
  z.object({ name: z.literal("done"), data: z.object({}) }),
]);
export type ClaudeStreamEvent = z.infer<typeof ClaudeStreamEventSchema>;

/**
 * What a function of the tool does when Claude uses it. `paid` calls an AI provider or a data source
 * billed by API key; `danger` cannot be undone, so Claude has to ask in the conversation first.
 */
export const ClaudeActionSchema = z.object({ id: z.string(), title: z.string(), risk: ClaudeRiskSchema, granted: z.boolean() });
export type ClaudeAction = z.infer<typeof ClaudeActionSchema>;

export const ClaudeActionGroupSchema = z.object({ id: z.string(), title: z.string(), actions: z.array(ClaudeActionSchema) });
export type ClaudeActionGroup = z.infer<typeof ClaudeActionGroupSchema>;

/** Only the functions that change; the others keep their setting. */
export const ClaudeGrantsSchema = z.union([
  z.object({ grants: z.record(z.string(), z.boolean()) }),
  /** A whole level: replaces every single choice, and functions added later follow it. */
  z.object({ risks: z.array(ClaudeRiskSchema) }),
]);
export type ClaudeGrants = z.infer<typeof ClaudeGrantsSchema>;

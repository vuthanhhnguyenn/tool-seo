import { z } from "zod";

export const RuleModuleSchema = z.enum([
  "keyword_research",
  "competitor_research",
  "outline",
  "article",
  "export_edit",
  "judge",
]);
export type RuleModule = z.infer<typeof RuleModuleSchema>;

export const ManagedRuleLevelSchema = z.enum(["H", "B", "W"]);
export type ManagedRuleLevel = z.infer<typeof ManagedRuleLevelSchema>;

export const ManagedRuleEnforceSchema = z.enum(["C", "J", "P"]);
export type ManagedRuleEnforce = z.infer<typeof ManagedRuleEnforceSchema>;

export const RuleStatsSchema = z.object({
  totalChecks: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  passRate: z.number().min(0).max(100).nullable(),
  lastCheckedAt: z.string().nullable(),
});
export type RuleStats = z.infer<typeof RuleStatsSchema>;

export const ManagedRuleSchema = z.object({
  key: z.string().min(1),
  id: z.string().min(1),
  module: RuleModuleSchema,
  step: z.string().min(1),
  title: z.string().min(1),
  description: z.string().min(1),
  defaultLevel: ManagedRuleLevelSchema,
  level: ManagedRuleLevelSchema,
  enforce: z.array(ManagedRuleEnforceSchema),
  enabled: z.boolean(),
  note: z.string().nullable(),
  hasOverride: z.boolean(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
  stats: RuleStatsSchema,
});
export type ManagedRule = z.infer<typeof ManagedRuleSchema>;

export const ManagedRuleListSchema = z.object({
  items: z.array(ManagedRuleSchema),
  total: z.number().int().min(0),
  days: z.number().int().min(1),
  page: z.number().int().min(1).optional(),
  limit: z.number().int().min(1).optional(),
  overrideCount: z.number().int().min(0).optional(),
  disabledCount: z.number().int().min(0).optional(),
});
export type ManagedRuleList = z.infer<typeof ManagedRuleListSchema>;

export const UpdateRuleOverrideSchema = z.object({
  enabled: z.boolean().optional(),
  level: ManagedRuleLevelSchema.optional(),
  note: z.string().trim().max(500).nullable().optional(),
  reason: z.string().trim().min(5, "Vui lòng nhập lý do sửa tối thiểu 5 ký tự").max(500),
});
export type UpdateRuleOverride = z.infer<typeof UpdateRuleOverrideSchema>;

export const ResetRuleOverrideSchema = z.object({
  reason: z.string().trim().min(5, "Vui lòng nhập lý do khôi phục tối thiểu 5 ký tự").max(500),
});
export type ResetRuleOverride = z.infer<typeof ResetRuleOverrideSchema>;

export const PhraseGroupDtoSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1),
  defaultItems: z.array(z.string()),
  items: z.array(z.string()),
  hasOverride: z.boolean(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string().nullable(),
});
export type PhraseGroupDto = z.infer<typeof PhraseGroupDtoSchema>;

export const UpdatePhraseGroupSchema = z.object({
  items: z.array(z.string().trim().min(1).max(200)).max(500),
  reason: z.string().trim().min(5, "Vui lòng nhập lý do sửa tối thiểu 5 ký tự").max(500),
});
export type UpdatePhraseGroup = z.infer<typeof UpdatePhraseGroupSchema>;

export const RuleAuditActionSchema = z.enum(["update", "reset", "rollback"]);
export type RuleAuditAction = z.infer<typeof RuleAuditActionSchema>;

export const RuleAuditTargetSchema = z.enum(["rule", "phrase_group"]);
export type RuleAuditTarget = z.infer<typeof RuleAuditTargetSchema>;

export const RuleAuditLogSchema = z.object({
  id: z.number().int().positive(),
  targetType: RuleAuditTargetSchema,
  targetKey: z.string().min(1),
  action: RuleAuditActionSchema,
  actor: z.string().min(1),
  reason: z.string().min(1),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  createdAt: z.string().min(1),
});
export type RuleAuditLog = z.infer<typeof RuleAuditLogSchema>;

export const RuleAuditLogListSchema = z.object({
  items: z.array(RuleAuditLogSchema),
  total: z.number().int().min(0),
  limit: z.number().int().min(1),
  offset: z.number().int().min(0),
});
export type RuleAuditLogList = z.infer<typeof RuleAuditLogListSchema>;

export const RollbackRuleAuditSchema = z.object({
  reason: z.string().trim().min(5, "Vui lòng nhập lý do hoàn tác tối thiểu 5 ký tự").max(500),
});
export type RollbackRuleAudit = z.infer<typeof RollbackRuleAuditSchema>;

export const RuleHealthItemSchema = z.object({
  ruleId: z.string().min(1),
  module: RuleModuleSchema.nullable(),
  title: z.string().min(1),
  level: ManagedRuleLevelSchema,
  totalChecks: z.number().int().min(0),
  failedCount: z.number().int().min(0),
  failRate: z.number().min(0).max(100),
  lastSeenAt: z.string().nullable(),
});
export type RuleHealthItem = z.infer<typeof RuleHealthItemSchema>;

export const RuleHealthSummarySchema = z.object({
  days: z.number().int().min(1),
  totalRuns: z.number().int().min(0),
  totalFindings: z.number().int().min(0),
  overrideCount: z.number().int().min(0),
  disabledCount: z.number().int().min(0),
  topViolated: z.array(RuleHealthItemSchema),
  recentAlerts: z.array(
    z.object({
      ruleId: z.string(),
      message: z.string(),
      level: ManagedRuleLevelSchema,
      createdAt: z.string(),
    }),
  ),
});
export type RuleHealthSummary = z.infer<typeof RuleHealthSummarySchema>;

// --- Rule Playground Chat & Auto Stress-Test ---

export const RulePlaygroundSuiteSchema = z.enum([
  "article",
  "outline",
  "competitor",
]);
export type RulePlaygroundSuite = z.infer<typeof RulePlaygroundSuiteSchema>;

export const RulePlaygroundScopeSchema = z.object({
  mode: z.enum(["single", "suite"]),
  ruleKey: z.string().min(1).optional(),
  suite: RulePlaygroundSuiteSchema.optional(),
});
export type RulePlaygroundScope = z.infer<typeof RulePlaygroundScopeSchema>;

export const RulePlaygroundContextSchema = z.object({
  focusKeyword: z.string().trim().max(200).default("hộp carton đóng hàng"),
  facts: z.string().trim().max(2000).default(""),
  competitorSample: z.string().trim().max(2000).default(""),
});
export type RulePlaygroundContext = z.infer<typeof RulePlaygroundContextSchema>;

export const RulePlaygroundMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(4000),
});
export type RulePlaygroundMessage = z.infer<typeof RulePlaygroundMessageSchema>;

export const RulePlaygroundFindingSchema = z.object({
  ruleId: z.string(),
  level: ManagedRuleLevelSchema,
  quote: z.string().nullable(),
  message: z.string(),
});
export type RulePlaygroundFinding = z.infer<typeof RulePlaygroundFindingSchema>;

export const RuleSandboxResultSchema = z.object({
  supported: z.boolean(),
  passed: z.boolean(),
  checkedRuleIds: z.array(z.string()),
  findings: z.array(RulePlaygroundFindingSchema),
  note: z.string().nullable().optional(),
});
export type RuleSandboxResult = z.infer<typeof RuleSandboxResultSchema>;

export const RulePlaygroundActionProposalSchema = z.object({
  type: z.enum(["add_phrase", "remove_phrase", "update_rule"]),
  label: z.string().min(1),
  reason: z.string().min(5),
  phraseGroupKey: z.string().nullable().optional(),
  phrase: z.string().nullable().optional(),
  ruleKey: z.string().nullable().optional(),
  enabled: z.boolean().nullable().optional(),
  level: ManagedRuleLevelSchema.nullable().optional(),
});
export type RulePlaygroundActionProposal = z.infer<
  typeof RulePlaygroundActionProposalSchema
>;

export const RulePlaygroundChatRequestSchema = z.object({
  scope: RulePlaygroundScopeSchema,
  message: z.string().trim().min(1).max(4000),
  runSandbox: z.boolean().default(true),
  context: RulePlaygroundContextSchema.optional(),
  history: z.array(RulePlaygroundMessageSchema).max(12).default([]),
});
export type RulePlaygroundChatRequest = z.infer<
  typeof RulePlaygroundChatRequestSchema
>;

export const RulePlaygroundChatResponseSchema = z.object({
  reply: z.string(),
  sandbox: RuleSandboxResultSchema.nullable(),
  proposals: z.array(RulePlaygroundActionProposalSchema),
  model: z.string().nullable(),
});
export type RulePlaygroundChatResponse = z.infer<
  typeof RulePlaygroundChatResponseSchema
>;

export const RuleStressTestRequestSchema = z.object({
  scope: RulePlaygroundScopeSchema,
  context: RulePlaygroundContextSchema.optional(),
});
export type RuleStressTestRequest = z.infer<typeof RuleStressTestRequestSchema>;

export const RuleStressTestCaseResultSchema = z.object({
  id: z.string(),
  label: z.string(),
  sampleText: z.string(),
  expected: z.enum(["fail", "pass"]),
  actual: z.enum(["fail", "pass"]),
  matchedExpectation: z.boolean(),
  findings: z.array(RulePlaygroundFindingSchema),
});
export type RuleStressTestCaseResult = z.infer<
  typeof RuleStressTestCaseResultSchema
>;

export const RuleStressTestResponseSchema = z.object({
  ruleSummary: z.string(),
  supported: z.boolean(),
  matchedCount: z.number().int().min(0),
  totalCount: z.number().int().min(0),
  cases: z.array(RuleStressTestCaseResultSchema),
  analysis: z.string(),
  proposals: z.array(RulePlaygroundActionProposalSchema),
  model: z.string().nullable(),
});
export type RuleStressTestResponse = z.infer<
  typeof RuleStressTestResponseSchema
>;

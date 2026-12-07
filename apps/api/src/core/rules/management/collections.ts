import type {
  ManagedRuleLevel,
  RuleAuditAction,
  RuleAuditTarget,
} from '@seo/shared';
import type { IndexSpec } from '../../db/indexes';

export const RULE_MGMT = {
  overrides: 'rule_overrides',
  phraseOverrides: 'rule_phrase_overrides',
  auditLogs: 'rule_audit_logs',
  executionLogs: 'rule_execution_logs',
} as const;

export type RuleOverrideDoc = {
  _id: string; // composite key: `${module}:${step}:${id}`
  ruleId: string;
  enabled: boolean;
  level: ManagedRuleLevel;
  note: string | null;
  updatedBy: string;
  updatedAt: string;
};

export type PhraseOverrideDoc = {
  _id: string; // key in phrases.vi.json
  items: string[];
  updatedBy: string;
  updatedAt: string;
};

export type RuleAuditLogDoc = {
  _id: number;
  targetType: RuleAuditTarget;
  targetKey: string;
  action: RuleAuditAction;
  actor: string;
  reason: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
};

export type RuleExecutionLogDoc = {
  _id: number;
  ruleIds: string[];
  findings: { ruleId: string; level: ManagedRuleLevel; message: string }[];
  passed: boolean;
  createdAt: string;
};

export const RULE_MGMT_INDEXES: IndexSpec[] = [
  { collection: RULE_MGMT.overrides, key: { ruleId: 1 } },
  { collection: RULE_MGMT.overrides, key: { updatedAt: -1 } },
  { collection: RULE_MGMT.auditLogs, key: { createdAt: -1 } },
  { collection: RULE_MGMT.auditLogs, key: { targetKey: 1, createdAt: -1 } },
  { collection: RULE_MGMT.auditLogs, key: { targetType: 1, createdAt: -1 } },
  { collection: RULE_MGMT.executionLogs, key: { createdAt: -1 } },
];

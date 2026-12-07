import type { Level } from '../engine/types';

export type RuntimeRuleOverride = {
  enabled: boolean;
  level: Level;
};

export type RuntimeExecutionRecord = {
  ruleIds: string[];
  findings: { ruleId: string; level: Level; message: string }[];
  passed: boolean;
};

export type RuleRuntimeHooks = {
  getRuleOverride(ruleId: string): RuntimeRuleOverride | undefined;
  getPhraseOverrides(): Record<string, string[]>;
  recordExecution(record: RuntimeExecutionRecord): void;
};

let hooks: RuleRuntimeHooks | null = null;

/**
 * Cầu nối runtime giữa RuleManagementService (MongoDB) và runner/config đồng bộ.
 * Khi chạy unit test độc lập (chưa khởi động Nest/Mongo), hooks = null -> giữ nguyên mặc định code.
 */
export function setRuleRuntimeHooks(next: RuleRuntimeHooks | null): void {
  hooks = next;
}

export function getRuleRuntimeOverride(
  ruleId: string,
): RuntimeRuleOverride | undefined {
  return hooks?.getRuleOverride(ruleId);
}

export function getRuntimePhraseOverrides(): Record<string, string[]> {
  return hooks?.getPhraseOverrides() ?? {};
}

export function recordRuntimeRuleExecution(
  record: RuntimeExecutionRecord,
): void {
  try {
    hooks?.recordExecution(record);
  } catch {
    // Không bao giờ làm gián đoạn luồng check rule nếu ghi log lỗi
  }
}

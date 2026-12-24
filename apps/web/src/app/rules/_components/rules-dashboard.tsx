"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ManagedRuleListSchema,
  ManagedRuleSchema,
  PhraseGroupDtoSchema,
  RuleAuditLogListSchema,
  RuleAuditLogSchema,
  RuleHealthSummarySchema,
  type ManagedRule,
  type ManagedRuleLevel,
  type PhraseGroupDto,
  type RuleAuditLog,
  type RuleAuditTarget,
  type RuleHealthSummary,
  type RuleModule,
} from "@seo/shared";
import { callBe, errorMessage } from "@/lib/be-client";
import { Modal } from "../../_components/modal";
import { StatusBadge } from "../../_components/status";
import { Pagination } from "../../_components/ui";
import { statusInfo } from "../../_utils/status.util";
import { RulePlaygroundChat } from "./rule-playground-chat";

type TabKey = "rules" | "phrases" | "health" | "audit" | "playground";

const MODULE_LABELS: Record<RuleModule, string> = {
  keyword_research: "Nghiên cứu từ khóa",
  competitor_research: "Nghiên cứu đối thủ",
  outline: "Dàn ý",
  article: "Viết bài",
  export_edit: "Sửa bài & Xuất HTML",
  judge: "AI Judge",
};


const ACTION_META: Record<RuleAuditLog["action"], { label: string; cls: string }> = {
  update: { label: "Cập nhật", cls: "bg-accent/8 text-accent" },
  reset: { label: "Khôi phục mặc định", cls: "bg-line text-text" },
  rollback: { label: "Hoàn tác (Rollback)", cls: "bg-accent/8 text-accent" },
};

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function summarizeSnapshot(obj: Record<string, unknown> | null): string {
  if (!obj) return "—";
  if ("items" in obj && Array.isArray(obj.items)) {
    const count = typeof obj.count === "number" ? obj.count : obj.items.length;
    const preview = (obj.items as unknown[]).slice(0, 4).map(String).join(", ");
    return `${count} cụm từ${preview ? ` (${preview}${count > 4 ? ", …" : ""})` : ""}`;
  }
  const parts: string[] = [];
  if (typeof obj.enabled === "boolean") parts.push(obj.enabled ? "Bật" : "Tắt");
  if (typeof obj.level === "string") parts.push(`Mức ${obj.level}`);
  if (typeof obj.note === "string" && obj.note) parts.push(`Ghi chú: "${obj.note}"`);
  return parts.length > 0 ? parts.join(" · ") : JSON.stringify(obj);
}

export function RulesDashboard() {
  const [tab, setTab] = useState<TabKey>("rules");
  const [playgroundRuleKey, setPlaygroundRuleKey] = useState<string | null>(null);
  const [days, setDays] = useState<number>(30);

  // Rules tab state
  const [moduleFilter, setModuleFilter] = useState<RuleModule | "">("");
  const [levelFilter, setLevelFilter] = useState<ManagedRuleLevel | "">("");
  const [search, setSearch] = useState("");
  const [rules, setRules] = useState<ManagedRule[]>([]);
  const [rulesTotal, setRulesTotal] = useState(0);
  const [rulesOverrideCount, setRulesOverrideCount] = useState(0);
  const [rulesDisabledCount, setRulesDisabledCount] = useState(0);
  const [rulesPage, setRulesPage] = useState(0);
  const [rulesPageSize, setRulesPageSize] = useState(20);
  const [rulesLoading, setRulesLoading] = useState(true);
  const [allRules, setAllRules] = useState<ManagedRule[]>([]);

  // Edit rule modal state
  const [editingRule, setEditingRule] = useState<ManagedRule | null>(null);
  const [editEnabled, setEditEnabled] = useState(true);
  const [editLevel, setEditLevel] = useState<ManagedRuleLevel>("B");
  const [editNote, setEditNote] = useState("");
  const [editReason, setEditReason] = useState("");
  const [saving, setSaving] = useState(false);

  // Phrases tab state
  const [phrases, setPhrases] = useState<PhraseGroupDto[]>([]);
  const [selectedPhraseKey, setSelectedPhraseKey] = useState<string>("banned");
  const [phraseDraftItems, setPhraseDraftItems] = useState<string[]>([]);
  const [newPhraseInput, setNewPhraseInput] = useState("");
  const [phraseReason, setPhraseReason] = useState("");
  const [phrasesLoading, setPhrasesLoading] = useState(false);

  // Health tab state
  const [health, setHealth] = useState<RuleHealthSummary | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  // Audit tab state
  const [auditLogs, setAuditLogs] = useState<RuleAuditLog[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(0);
  const [auditPageSize, setAuditPageSize] = useState(20);
  const [auditTargetType, setAuditTargetType] = useState<RuleAuditTarget | "">("");
  const [auditSearchKey, setAuditSearchKey] = useState("");
  const [auditLoading, setAuditLoading] = useState(false);
  const [rollbackLog, setRollbackLog] = useState<RuleAuditLog | null>(null);
  const [rollbackReason, setRollbackReason] = useState("");

  // Global feedback
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToast(msg);
    globalThis.setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 4000);
  };

  const loadRules = useCallback(async () => {
    setRulesLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        days: String(days),
        limit: String(rulesPageSize),
        page: String(rulesPage + 1),
      });
      if (moduleFilter) qs.set("module", moduleFilter);
      if (levelFilter) qs.set("level", levelFilter);
      if (search.trim()) qs.set("q", search.trim());
      const res = await callBe(ManagedRuleListSchema, `rules/manage/rules?${qs.toString()}`);
      setRules(res.items);
      setRulesTotal(res.total);
      setRulesOverrideCount(res.overrideCount ?? res.items.filter((r) => r.hasOverride).length);
      setRulesDisabledCount(res.disabledCount ?? res.items.filter((r) => !r.enabled).length);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRulesLoading(false);
    }
  }, [days, moduleFilter, levelFilter, search, rulesPage, rulesPageSize]);

  const loadAllRules = useCallback(async () => {
    try {
      const res = await callBe(ManagedRuleListSchema, `rules/manage/rules?days=${days}`);
      setAllRules(res.items);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [days]);

  const loadPhrases = useCallback(async () => {
    setPhrasesLoading(true);
    setError(null);
    try {
      const res = await callBe(PhraseGroupDtoSchema.array(), "rules/manage/phrases");
      setPhrases(res);
      const current = res.find((g) => g.key === selectedPhraseKey) ?? res[0];
      if (current) {
        setSelectedPhraseKey(current.key);
        setPhraseDraftItems(current.items);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPhrasesLoading(false);
    }
  }, [selectedPhraseKey]);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setError(null);
    try {
      const res = await callBe(RuleHealthSummarySchema, `rules/manage/health?days=${days}`);
      setHealth(res);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setHealthLoading(false);
    }
  }, [days]);

  const loadAudit = useCallback(async () => {
    setAuditLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({
        limit: String(auditPageSize),
        page: String(auditPage + 1),
      });
      if (auditTargetType) qs.set("targetType", auditTargetType);
      if (auditSearchKey.trim()) qs.set("targetKey", auditSearchKey.trim());
      const res = await callBe(RuleAuditLogListSchema, `rules/manage/audit-logs?${qs.toString()}`);
      setAuditLogs(res.items);
      setAuditTotal(res.total);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setAuditLoading(false);
    }
  }, [auditTargetType, auditSearchKey, auditPage, auditPageSize]);

  useEffect(() => {
    const id = globalThis.setTimeout(() => {
      if (tab === "rules") void loadRules();
      else if (tab === "phrases") void loadPhrases();
      else if (tab === "health") void loadHealth();
      else if (tab === "audit") void loadAudit();
      else if (tab === "playground") {
        void loadAllRules();
        void loadPhrases();
      }
    }, 0);
    return () => globalThis.clearTimeout(id);
  }, [tab, loadRules, loadAllRules, loadPhrases, loadHealth, loadAudit]);

  const selectedPhraseGroup = useMemo(
    () => phrases.find((p) => p.key === selectedPhraseKey) ?? null,
    [phrases, selectedPhraseKey],
  );

  const openEditRule = (rule: ManagedRule) => {
    setEditingRule(rule);
    setEditEnabled(rule.enabled);
    setEditLevel(rule.level);
    setEditNote(rule.note ?? "");
    setEditReason("");
    setError(null);
  };

  const handleSaveRule = async () => {
    if (!editingRule) return;
    if (editReason.trim().length < 5) {
      setError("Vui lòng nhập lý do sửa tối thiểu 5 ký tự để ghi Audit Log.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await callBe(ManagedRuleSchema, `rules/manage/rules/${encodeURIComponent(editingRule.key)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          enabled: editEnabled,
          level: editLevel,
          note: editNote.trim() || null,
          reason: editReason.trim(),
        }),
      });
      setEditingRule(null);
      showToast(`Đã cập nhật rule ${editingRule.id} và ghi Audit Log.`);
      await loadRules();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleResetRule = async () => {
    if (!editingRule) return;
    if (editReason.trim().length < 5) {
      setError("Vui lòng nhập lý do khôi phục tối thiểu 5 ký tự.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await callBe(
        ManagedRuleSchema,
        `rules/manage/rules/${encodeURIComponent(editingRule.key)}/reset`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: editReason.trim() }),
        },
      );
      setEditingRule(null);
      showToast(`Đã khôi phục mặc định cho rule ${editingRule.id}.`);
      await loadRules();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleAddPhrases = () => {
    const incoming = newPhraseInput
      .split(/\r?\n|,/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    setPhraseDraftItems((prev) => Array.from(new Set([...prev, ...incoming])));
    setNewPhraseInput("");
  };

  const handleSavePhrases = async () => {
    if (!selectedPhraseGroup) return;
    if (phraseReason.trim().length < 5) {
      setError("Vui lòng nhập lý do sửa từ điển tối thiểu 5 ký tự.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await callBe(
        PhraseGroupDtoSchema,
        `rules/manage/phrases/${encodeURIComponent(selectedPhraseGroup.key)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            items: phraseDraftItems,
            reason: phraseReason.trim(),
          }),
        },
      );
      setPhrases((prev) => prev.map((g) => (g.key === updated.key ? updated : g)));
      setPhraseDraftItems(updated.items);
      setPhraseReason("");
      showToast(`Đã lưu nhóm từ "${updated.label}" và ghi Audit Log.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPhrases = async () => {
    if (!selectedPhraseGroup) return;
    if (phraseReason.trim().length < 5) {
      setError("Vui lòng nhập lý do khôi phục tối thiểu 5 ký tự.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await callBe(
        PhraseGroupDtoSchema,
        `rules/manage/phrases/${encodeURIComponent(selectedPhraseGroup.key)}/reset`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ reason: phraseReason.trim() }),
        },
      );
      setPhrases((prev) => prev.map((g) => (g.key === updated.key ? updated : g)));
      setPhraseDraftItems(updated.items);
      setPhraseReason("");
      showToast(`Đã khôi phục mặc định nhóm "${updated.label}".`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmRollback = async () => {
    if (!rollbackLog) return;
    if (rollbackReason.trim().length < 5) {
      setError("Vui lòng nhập lý do hoàn tác tối thiểu 5 ký tự.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await callBe(RuleAuditLogSchema, `rules/manage/audit-logs/${rollbackLog.id}/rollback`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ reason: rollbackReason.trim() }),
      });
      setRollbackLog(null);
      setRollbackReason("");
      showToast(`Đã hoàn tác thay đổi #${rollbackLog.id} và ghi Audit Log mới.`);
      await loadAudit();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const overrideCount = rulesOverrideCount;
  const disabledCount = rulesDisabledCount;

  return (
    <div className="flex flex-col gap-5">
      {/* Feedback */}
      {error && (
        <div className="rounded-lg border border-danger/25 bg-danger/8 px-4 py-3 text-sm text-danger">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-lg border border-ok/25 bg-ok/8 px-4 py-3 text-sm text-ok">
          {toast}
        </div>
      )}

      {/* 5 Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="segmented segmented-scroll max-w-full">
        {(
          [
            { key: "rules", label: `Danh sách Rule (${rulesTotal})` },
            { key: "phrases", label: "Từ điển & Từ cấm" },
            { key: "health", label: "Thống kê định kỳ" },
            { key: "audit", label: "Audit Log" },
            { key: "playground", label: "Trợ lý kiểm thử Rule" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>
          <select
            id="rule-days"
            aria-label="Kỳ thống kê"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="field field-auto"
          >
            <option value={7}>7 ngày gần nhất</option>
            <option value={30}>30 ngày gần nhất</option>
            <option value={90}>90 ngày gần nhất</option>
          </select>
      </div>

      {/* TAB 1: DANH SÁCH RULE */}
      {tab === "rules" && (
        <div className="flex flex-col gap-4">
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="card">
              <div className="text-xs text-muted">Tổng số Rule đang lọc</div>
              <div className="mt-1 text-2xl font-semibold text-text">{rulesTotal}</div>
            </div>
            <div className="card">
              <div className="text-xs text-muted">Đã tùy chỉnh trên UI</div>
              <div className="mt-1 text-2xl font-semibold text-text">{overrideCount}</div>
            </div>
            <div className="card">
              <div className="text-xs text-muted">Đang tạm tắt</div>
              <div className="mt-1 text-2xl font-semibold text-text">{disabledCount}</div>
            </div>
            <div className="card">
              <div className="text-xs text-muted">Kỳ theo dõi vi phạm</div>
              <div className="mt-1 text-2xl font-semibold text-text">{days} ngày</div>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3 card">
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setRulesPage(0);
              }}
              placeholder="Tìm theo mã rule (VD: OL-01, WR-04, CO-05) hoặc mô tả..."
              className="field min-w-[240px] flex-1"
            />
            <select
              value={moduleFilter}
              onChange={(e) => {
                setModuleFilter(e.target.value as RuleModule | "");
                setRulesPage(0);
              }}
              className="field field-auto"
            >
              <option value="">Tất cả module</option>
              {(Object.keys(MODULE_LABELS) as RuleModule[]).map((m) => (
                <option key={m} value={m}>
                  {MODULE_LABELS[m]}
                </option>
              ))}
            </select>
            <select
              value={levelFilter}
              onChange={(e) => {
                setLevelFilter(e.target.value as ManagedRuleLevel | "");
                setRulesPage(0);
              }}
              className="field field-auto"
            >
              <option value="">Tất cả mức độ</option>
              <option value="H">H · Chặn cứng</option>
              <option value="B">B · Bắt buộc sửa</option>
              <option value="W">W · Cảnh báo</option>
            </select>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-line bg-surface ">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="px-4 py-3">Mã / Module</th>
                  <th className="px-4 py-3">Tên &amp; Mô tả nghiệp vụ</th>
                  <th className="px-4 py-3">Mức độ</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Vi phạm ({days}n)</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rulesLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Đang tải danh sách rule từ hệ thống...
                    </td>
                  </tr>
                ) : rules.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted">
                      Không có rule nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  rules.map((r) => (
                    <tr key={r.key} className="hover:bg-raised">
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-sm font-semibold text-text">{r.id}</div>
                        <div className="mt-0.5 text-xs text-muted">
                          {MODULE_LABELS[r.module]} · {r.step}
                        </div>
                        {r.hasOverride && (
                          <span className="mt-1 inline-block rounded bg-accent/8 px-1.5 py-0.5 text-xs font-medium text-accent">
                            Đã tùy chỉnh
                          </span>
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 align-top">
                        <div className="font-semibold text-text">{r.title}</div>
                        <p className="mt-0.5 text-xs text-muted">{r.description}</p>
                        {r.note && (
                          <p className="mt-1 rounded bg-warn/8 px-2 py-1 text-xs text-warn">
                            Ghi chú rà soát: {r.note}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusBadge {...statusInfo("rule", r.level)} />
                        {r.level !== r.defaultLevel && (
                          <div className="mt-1 text-xs text-muted">
                            Mặc định: {r.defaultLevel}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <StatusBadge tone={r.enabled ? "done" : "idle"} label={r.enabled ? "Đang bật" : "Đã tắt"} />
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {r.stats.totalChecks > 0 ? (
                          <div>
                            <div className="font-semibold text-text">
                              {r.stats.failedCount}/{r.stats.totalChecks}
                            </div>
                            <div className="text-xs text-muted">
                              Pass {r.stats.passRate}%
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted">Chưa chạy</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setPlaygroundRuleKey(r.key);
                              setTab("playground");
                            }}
                            className="btn btn-sm whitespace-nowrap"
                          >
                            Kiểm thử
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditRule(r)}
                            className="btn btn-sm whitespace-nowrap"
                          >
                            Sửa rule
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            total={rulesTotal}
            page={rulesPage}
            pageSize={rulesPageSize}
            onPageChange={setRulesPage}
            onPageSizeChange={(size) => {
              setRulesPageSize(size);
              setRulesPage(0);
            }}
          />
        </div>
      )}

      {/* TAB 2: TỪ ĐIỂN & TỪ CẤM */}
      {tab === "phrases" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex max-h-[640px] flex-col gap-1 overflow-y-auto card lg:col-span-4">
            <div className="px-2 pb-2 text-xs font-semibold text-muted">
              25 Nhóm từ điển ({phrases.length})
            </div>
            {phrasesLoading ? (
              <div className="p-4 text-sm text-muted">Đang tải...</div>
            ) : (
              phrases.map((g) => (
                <button
                  key={g.key}
                  type="button"
                  onClick={() => {
                    setSelectedPhraseKey(g.key);
                    setPhraseDraftItems(g.items);
                    setPhraseReason("");
                  }}
                  className={`flex items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition ${
                    selectedPhraseKey === g.key
                      ? "bg-accent/8 text-accent"
                      : "text-text hover:bg-raised"
                  }`}
                >
                  <span className="truncate font-medium">{g.label}</span>
                  <span
                    className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-xs ${
                      selectedPhraseKey === g.key
                        ? "bg-accent/8 text-accent"
                        : "bg-raised text-muted"
                    }`}
                  >
                    {g.items.length}
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-col gap-4 card lg:col-span-8">
            {selectedPhraseGroup ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-semibold text-text">
                      {selectedPhraseGroup.label}
                    </h2>
                    <p className="text-sm text-muted">{selectedPhraseGroup.description}</p>
                    <p className="mt-1 text-xs text-muted">
                      Mã nhóm: <code>{selectedPhraseGroup.key}</code>
                      {selectedPhraseGroup.hasOverride && selectedPhraseGroup.updatedBy
                        ? ` · Sửa lần cuối bởi ${selectedPhraseGroup.updatedBy} (${fmtDate(selectedPhraseGroup.updatedAt)})`
                        : " · Đang dùng danh sách mặc định"}
                    </p>
                  </div>
                </div>

                {/* Add phrases */}
                <div className="flex flex-col gap-2 sm:flex-row">
                  <textarea
                    rows={2}
                    value={newPhraseInput}
                    onChange={(e) => setNewPhraseInput(e.target.value)}
                    placeholder="Nhập cụm từ cần thêm (ngăn cách bằng dấu phẩy hoặc xuống dòng)..."
                    className="field flex-1"
                  />
                  <button
                    type="button"
                    onClick={handleAddPhrases}
                    className="btn shrink-0 self-start"
                  >
                    Thêm vào danh sách
                  </button>
                </div>

                {/* Chips */}
                <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto rounded-lg border border-line bg-raised p-3">
                  {phraseDraftItems.length === 0 ? (
                    <span className="text-xs text-muted">Danh sách đang trống.</span>
                  ) : (
                    phraseDraftItems.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-xs text-text"
                      >
                        {item}
                        <button
                          type="button"
                          onClick={() =>
                            setPhraseDraftItems((prev) => prev.filter((x) => x !== item))
                          }
                          className="text-muted hover:text-danger"
                          aria-label={`Xóa ${item}`}
                        >
                          ×
                        </button>
                      </span>
                    ))
                  )}
                </div>

                {/* Audit reason + actions */}
                <div className="flex flex-col gap-3 border-t border-line pt-4">
                  <input
                    type="text"
                    value={phraseReason}
                    onChange={(e) => setPhraseReason(e.target.value)}
                    placeholder="Lý do chỉnh sửa (bắt buộc tối thiểu 5 ký tự để ghi Audit Log)..."
                    className="field"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSavePhrases()}
                      className="btn btn-primary"
                    >
                      {saving ? "Đang lưu..." : "Lưu danh sách & Ghi Audit Log"}
                    </button>
                    {selectedPhraseGroup.hasOverride && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleResetPhrases()}
                        className="btn"
                      >
                        Khôi phục mặc định
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-sm text-muted">Chọn một nhóm từ điển bên trái.</div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: THỐNG KÊ ĐỊNH KỲ */}
      {tab === "health" && (
        <div className="flex flex-col gap-4">
          {healthLoading || !health ? (
            <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
              Đang tổng hợp log chạy rule trong {days} ngày...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="card">
                  <div className="text-xs text-muted">Tổng lượt check rule</div>
                  <div className="mt-1 text-2xl font-semibold text-text">{health.totalRuns}</div>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Tổng số vi phạm ghi nhận</div>
                  <div className="mt-1 text-2xl font-semibold text-text">{health.totalFindings}</div>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Rule đang tùy chỉnh</div>
                  <div className="mt-1 text-2xl font-semibold text-text">
                    {health.overrideCount}
                  </div>
                </div>
                <div className="card">
                  <div className="text-xs text-muted">Rule đang tạm tắt</div>
                  <div className="mt-1 text-2xl font-semibold text-text">
                    {health.disabledCount}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="overflow-x-auto card lg:col-span-7">
                  <h2 className="mb-3 text-base font-semibold text-text">
                    Top Rule hay vi phạm nhất ({health.days} ngày)
                  </h2>
                  {health.topViolated.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted">
                      Chưa ghi nhận vi phạm nào trong {health.days} ngày qua. Log sẽ tự động tích lũy mỗi khi hệ thống kiểm tra dàn ý, bài viết hoặc đối thủ.
                    </p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-line text-xs text-muted">
                          <th className="py-2">Rule</th>
                          <th className="py-2">Module</th>
                          <th className="py-2 text-right">Lỗi / Tổng</th>
                          <th className="py-2 text-right">Tỷ lệ lỗi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {health.topViolated.map((item) => (
                          <tr key={item.ruleId}>
                            <td className="py-2">
                              <span className="font-mono font-semibold text-text">
                                {item.ruleId}
                              </span>
                              <div className="text-xs text-muted">{item.title}</div>
                            </td>
                            <td className="py-2 text-xs text-muted">
                              {item.module ? MODULE_LABELS[item.module] : "—"}
                            </td>
                            <td className="py-2 text-right font-medium">
                              {item.failedCount}/{item.totalChecks}
                            </td>
                            <td className="py-2 text-right font-semibold text-danger">
                              {item.failRate}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="card lg:col-span-5">
                  <h2 className="mb-3 text-base font-semibold text-text">
                    Vi phạm ghi nhận gần nhất
                  </h2>
                  {health.recentAlerts.length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted">
                      Chưa có cảnh báo gần đây.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {health.recentAlerts.map((a, idx) => (
                        <div
                          key={`${a.ruleId}-${a.createdAt}-${idx}`}
                          className="rounded-lg border border-line bg-raised p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-semibold text-text">{a.ruleId}</span>
                            <span className="text-muted">{fmtDate(a.createdAt)}</span>
                          </div>
                          <p className="mt-1 text-text">{a.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: AUDIT LOG */}
      {tab === "audit" && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3 card">
            <select
              value={auditTargetType}
              onChange={(e) => {
                setAuditTargetType(e.target.value as RuleAuditTarget | "");
                setAuditPage(0);
              }}
              className="field field-auto"
            >
              <option value="">Tất cả đối tượng</option>
              <option value="rule">Quy tắc (Rule)</option>
              <option value="phrase_group">Nhóm từ điển</option>
            </select>
            <input
              type="text"
              value={auditSearchKey}
              onChange={(e) => {
                setAuditSearchKey(e.target.value);
                setAuditPage(0);
              }}
              placeholder="Lọc theo mã đối tượng (VD: outline:outline:OL-01 hoặc banned)..."
              className="field min-w-[240px] flex-1"
            />
            <span className="text-xs text-muted">Tổng: {auditTotal} bản ghi</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-line bg-surface ">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-muted">
                  <th className="px-4 py-3">Thời gian &amp; Người sửa</th>
                  <th className="px-4 py-3">Hành động &amp; Đối tượng</th>
                  <th className="px-4 py-3">Trước và sau</th>
                  <th className="px-4 py-3">Lý do</th>
                  <th className="px-4 py-3 text-right">Hoàn tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {auditLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Đang tải Audit Log...
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-muted">
                      Chưa có thay đổi nào được ghi nhận. Mọi thao tác sửa rule hoặc từ điển đều sẽ được lưu tại đây.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-raised">
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-text">{log.actor}</div>
                        <div className="text-xs text-muted">
                          #{log.id} · {fmtDate(log.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_META[log.action].cls}`}
                        >
                          {ACTION_META[log.action].label}
                        </span>
                        <div className="mt-1 font-mono text-xs text-text">{log.targetKey}</div>
                      </td>
                      <td className="max-w-sm px-4 py-3 align-top text-xs">
                        <div className="text-muted">
                          Trước: <span className="text-text">{summarizeSnapshot(log.before)}</span>
                        </div>
                        <div className="mt-0.5 text-muted">
                          Sau: <span className="font-medium text-text">{summarizeSnapshot(log.after)}</span>
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3 align-top text-xs text-text">
                        {log.reason}
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {log.before && (
                          <button
                            type="button"
                            onClick={() => {
                              setRollbackLog(log);
                              setRollbackReason("");
                              setError(null);
                            }}
                            className="btn btn-sm"
                          >
                            Rollback
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            total={auditTotal}
            page={auditPage}
            pageSize={auditPageSize}
            onPageChange={setAuditPage}
            onPageSizeChange={(size) => {
              setAuditPageSize(size);
              setAuditPage(0);
            }}
          />
        </div>
      )}

      {/* TAB 5: TRỢ LÝ KIỂM THỬ RULE */}
      {tab === "playground" && (
        <RulePlaygroundChat
          rules={allRules.length > 0 ? allRules : rules}
          phrases={phrases}
          initialRuleKey={playgroundRuleKey}
          onAppliedChange={async () => {
            await Promise.all([loadRules(), loadAllRules(), loadPhrases()]);
          }}
          onError={(msg) => setError(msg)}
          onToast={(msg) => showToast(msg)}
        />
      )}

      {/* MODAL: SỬA RULE */}
      {editingRule && (
        <Modal
          title={`Chỉnh sửa Rule ${editingRule.id}`}
          description={`${MODULE_LABELS[editingRule.module]} · ${editingRule.step} · ${editingRule.title}`}
          onClose={() => setEditingRule(null)}
        >
            <div className="mt-4 flex flex-col gap-4">
              <label className="flex items-center gap-2 text-sm font-medium text-text">
                <input
                  type="checkbox"
                  checked={editEnabled}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-line"
                />
                Kích hoạt rule này khi kiểm tra tự động
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">
                  Mức độ xử lý (mặc định: {editingRule.defaultLevel})
                </label>
                <select
                  value={editLevel}
                  onChange={(e) => setEditLevel(e.target.value as ManagedRuleLevel)}
                  className="field"
                >
                  <option value="H">H · Chặn cứng (Hard stop)</option>
                  <option value="B">B · Bắt buộc sửa (Blocking)</option>
                  <option value="W">W · Cảnh báo (Warning)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">
                  Ghi chú rà soát định kỳ (tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="VD: Đã hạ xuống W trong kỳ T12 để theo dõi thêm..."
                  className="field"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-muted">
                  Lý do thay đổi (bắt buộc cho Audit Log) *
                </label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Nhập lý do rõ ràng (tối thiểu 5 ký tự)..."
                  className="field"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {editingRule.hasOverride && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetRule()}
                  className="btn btn-sm mr-auto"
                >
                  Khôi phục mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="btn"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRule()}
                className="btn btn-primary"
              >
                {saving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
        </Modal>
      )}

      {/* MODAL: ROLLBACK AUDIT LOG */}
      {rollbackLog && (
        <Modal
          title={`Hoàn tác thay đổi #${rollbackLog.id}`}
          description={<>Đối tượng: <code>{rollbackLog.targetKey}</code></>}
          onClose={() => setRollbackLog(null)}
        >
            <div className="mt-3 rounded-lg bg-raised p-3 text-xs text-text">
              Khôi phục về trạng thái trước đó:{" "}
              <strong>{summarizeSnapshot(rollbackLog.before)}</strong>
            </div>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-muted">
                Lý do hoàn tác (bắt buộc) *
              </label>
              <input
                type="text"
                value={rollbackReason}
                onChange={(e) => setRollbackReason(e.target.value)}
                placeholder="Nhập lý do hoàn tác..."
                className="field"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRollbackLog(null)}
                className="btn"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmRollback()}
                className="btn btn-primary"
              >
                {saving ? "Đang hoàn tác..." : "Hoàn tác"}
              </button>
            </div>
        </Modal>
      )}
    </div>
  );
}

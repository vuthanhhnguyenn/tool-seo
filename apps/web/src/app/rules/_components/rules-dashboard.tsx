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

const LEVEL_META: Record<ManagedRuleLevel, { label: string; cls: string }> = {
  H: { label: "H · Chặn cứng", cls: "bg-red-100 text-red-800 border-red-200" },
  B: { label: "B · Bắt buộc sửa", cls: "bg-amber-100 text-amber-800 border-amber-200" },
  W: { label: "W · Cảnh báo", cls: "bg-sky-100 text-sky-800 border-sky-200" },
};

const ACTION_META: Record<RuleAuditLog["action"], { label: string; cls: string }> = {
  update: { label: "Cập nhật", cls: "bg-indigo-100 text-indigo-800" },
  reset: { label: "Khôi phục mặc định", cls: "bg-slate-200 text-slate-800" },
  rollback: { label: "Hoàn tác (Rollback)", cls: "bg-purple-100 text-purple-800" },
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
  const [rulesLoading, setRulesLoading] = useState(true);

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
      const qs = new URLSearchParams({ days: String(days) });
      if (moduleFilter) qs.set("module", moduleFilter);
      if (levelFilter) qs.set("level", levelFilter);
      if (search.trim()) qs.set("q", search.trim());
      const res = await callBe(ManagedRuleListSchema, `rules/manage/rules?${qs.toString()}`);
      setRules(res.items);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRulesLoading(false);
    }
  }, [days, moduleFilter, levelFilter, search]);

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
      const qs = new URLSearchParams({ limit: "50", offset: "0" });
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
  }, [auditTargetType, auditSearchKey]);

  useEffect(() => {
    const id = globalThis.setTimeout(() => {
      if (tab === "rules") void loadRules();
      else if (tab === "phrases") void loadPhrases();
      else if (tab === "health") void loadHealth();
      else if (tab === "audit") void loadAudit();
      else if (tab === "playground") {
        void loadRules();
        void loadPhrases();
      }
    }, 0);
    return () => globalThis.clearTimeout(id);
  }, [tab, loadRules, loadPhrases, loadHealth, loadAudit]);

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

  const overrideCount = useMemo(() => rules.filter((r) => r.hasOverride).length, [rules]);
  const disabledCount = useMemo(() => rules.filter((r) => !r.enabled).length, [rules]);

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-4 md:p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div>
          <h1 className="text-xl font-bold text-slate-900">
            Quản lý Rule hệ thống &amp; Nhật ký Kiểm toán (Audit Log)
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Trích xuất trực tiếp toàn bộ quy tắc kiểm duyệt của Từ khóa, Đối thủ, Dàn ý và Viết bài. Hỗ trợ rà soát định kỳ, bật/tắt, chỉnh mức độ, sửa từ cấm và hoàn tác theo Audit Log.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-slate-500" htmlFor="rule-days">
            Kỳ thống kê:
          </label>
          <select
            id="rule-days"
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-800"
          >
            <option value={7}>7 ngày gần nhất</option>
            <option value={30}>30 ngày gần nhất</option>
            <option value={90}>90 ngày gần nhất</option>
          </select>
        </div>
      </div>

      {/* Feedback */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {toast && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {toast}
        </div>
      )}

      {/* 5 Tabs */}
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        {(
          [
            { key: "rules", label: `Danh sách Rule (${rules.length})` },
            { key: "phrases", label: "Từ điển & Từ cấm" },
            { key: "health", label: "Thống kê định kỳ" },
            { key: "audit", label: "Audit Log" },
            { key: "playground", label: "💬 Trợ lý kiểm thử Rule" },
          ] as const
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
              tab === t.key
                ? "bg-navy text-white shadow-sm"
                : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: DANH SÁCH RULE */}
      {tab === "rules" && (
        <div className="flex flex-col gap-4">
          {/* KPI strip */}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Tổng số Rule đang lọc</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{rules.length}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Đã tùy chỉnh trên UI</div>
              <div className="mt-1 text-2xl font-bold text-indigo-700">{overrideCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Đang tạm tắt</div>
              <div className="mt-1 text-2xl font-bold text-amber-700">{disabledCount}</div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="text-xs text-slate-500">Kỳ theo dõi vi phạm</div>
              <div className="mt-1 text-2xl font-bold text-slate-900">{days} ngày</div>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm theo mã rule (VD: OL-01, WR-04, CO-05) hoặc mô tả..."
              className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value as RuleModule | "")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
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
              onChange={(e) => setLevelFilter(e.target.value as ManagedRuleLevel | "")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Tất cả mức độ</option>
              <option value="H">H · Chặn cứng</option>
              <option value="B">B · Bắt buộc sửa</option>
              <option value="W">W · Cảnh báo</option>
            </select>
          </div>

          {/* Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <th className="px-4 py-3">Mã / Module</th>
                  <th className="px-4 py-3">Tên &amp; Mô tả nghiệp vụ</th>
                  <th className="px-4 py-3">Mức độ</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Vi phạm ({days}n)</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rulesLoading ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Đang tải danh sách rule từ hệ thống...
                    </td>
                  </tr>
                ) : rules.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Không có rule nào khớp bộ lọc.
                    </td>
                  </tr>
                ) : (
                  rules.map((r) => (
                    <tr key={r.key} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 align-top">
                        <div className="font-mono text-sm font-bold text-slate-900">{r.id}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {MODULE_LABELS[r.module]} · {r.step}
                        </div>
                        {r.hasOverride && (
                          <span className="mt-1 inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] font-medium text-indigo-700">
                            Đã tùy chỉnh
                          </span>
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 align-top">
                        <div className="font-semibold text-slate-900">{r.title}</div>
                        <p className="mt-0.5 text-xs text-slate-600">{r.description}</p>
                        {r.note && (
                          <p className="mt-1 rounded bg-amber-50 px-2 py-1 text-xs text-amber-900">
                            Ghi chú rà soát: {r.note}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${LEVEL_META[r.level].cls}`}
                        >
                          {LEVEL_META[r.level].label}
                        </span>
                        {r.level !== r.defaultLevel && (
                          <div className="mt-1 text-[11px] text-slate-400">
                            Mặc định: {r.defaultLevel}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${
                            r.enabled
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-slate-200 text-slate-600"
                          }`}
                        >
                          {r.enabled ? "Đang bật" : "Đã tắt"}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right align-top">
                        {r.stats.totalChecks > 0 ? (
                          <div>
                            <div className="font-semibold text-slate-900">
                              {r.stats.failedCount}/{r.stats.totalChecks}
                            </div>
                            <div className="text-xs text-slate-500">
                              Pass {r.stats.passRate}%
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Chưa chạy</span>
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
                            className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                          >
                            Kiểm thử
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditRule(r)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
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
        </div>
      )}

      {/* TAB 2: TỪ ĐIỂN & TỪ CẤM */}
      {tab === "phrases" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="flex max-h-[640px] flex-col gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-3 lg:col-span-4">
            <div className="px-2 pb-2 text-xs font-semibold uppercase text-slate-500">
              25 Nhóm từ điển ({phrases.length})
            </div>
            {phrasesLoading ? (
              <div className="p-4 text-sm text-slate-500">Đang tải...</div>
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
                      ? "bg-navy text-white"
                      : "text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <span className="truncate font-medium">{g.label}</span>
                  <span
                    className={`ml-2 shrink-0 rounded-full px-2 py-0.5 text-xs ${
                      selectedPhraseKey === g.key
                        ? "bg-white/20 text-white"
                        : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {g.items.length}
                  </span>
                </button>
              ))
            )}
          </div>

          <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8">
            {selectedPhraseGroup ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {selectedPhraseGroup.label}
                    </h2>
                    <p className="text-sm text-slate-600">{selectedPhraseGroup.description}</p>
                    <p className="mt-1 text-xs text-slate-400">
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
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleAddPhrases}
                    className="shrink-0 rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
                  >
                    + Thêm vào danh sách
                  </button>
                </div>

                {/* Chips */}
                <div className="flex max-h-64 flex-wrap gap-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-3">
                  {phraseDraftItems.length === 0 ? (
                    <span className="text-xs text-slate-400">Danh sách đang trống.</span>
                  ) : (
                    phraseDraftItems.map((item) => (
                      <span
                        key={item}
                        className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1 text-xs text-slate-800"
                      >
                        {item}
                        <button
                          type="button"
                          onClick={() =>
                            setPhraseDraftItems((prev) => prev.filter((x) => x !== item))
                          }
                          className="text-slate-400 hover:text-red-600"
                          aria-label={`Xóa ${item}`}
                        >
                          ×
                        </button>
                      </span>
                    ))
                  )}
                </div>

                {/* Audit reason + actions */}
                <div className="flex flex-col gap-3 border-t border-slate-200 pt-4">
                  <input
                    type="text"
                    value={phraseReason}
                    onChange={(e) => setPhraseReason(e.target.value)}
                    placeholder="Lý do chỉnh sửa (bắt buộc tối thiểu 5 ký tự để ghi Audit Log)..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSavePhrases()}
                      className="rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
                    >
                      {saving ? "Đang lưu..." : "Lưu danh sách & Ghi Audit Log"}
                    </button>
                    {selectedPhraseGroup.hasOverride && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleResetPhrases()}
                        className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Khôi phục mặc định
                      </button>
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="text-sm text-slate-500">Chọn một nhóm từ điển bên trái.</div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: THỐNG KÊ ĐỊNH KỲ */}
      {tab === "health" && (
        <div className="flex flex-col gap-4">
          {healthLoading || !health ? (
            <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              Đang tổng hợp log chạy rule trong {days} ngày...
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Tổng lượt check rule</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">{health.totalRuns}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Tổng số vi phạm ghi nhận</div>
                  <div className="mt-1 text-2xl font-bold text-red-700">{health.totalFindings}</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Rule đang tùy chỉnh</div>
                  <div className="mt-1 text-2xl font-bold text-indigo-700">
                    {health.overrideCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Rule đang tạm tắt</div>
                  <div className="mt-1 text-2xl font-bold text-amber-700">
                    {health.disabledCount}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-4 lg:col-span-7">
                  <h2 className="mb-3 text-base font-bold text-slate-900">
                    Top Rule hay vi phạm nhất ({health.days} ngày)
                  </h2>
                  {health.topViolated.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">
                      Chưa ghi nhận vi phạm nào trong {health.days} ngày qua. Log sẽ tự động tích lũy mỗi khi hệ thống kiểm tra dàn ý, bài viết hoặc đối thủ.
                    </p>
                  ) : (
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs text-slate-500">
                          <th className="py-2">Rule</th>
                          <th className="py-2">Module</th>
                          <th className="py-2 text-right">Lỗi / Tổng</th>
                          <th className="py-2 text-right">Tỷ lệ lỗi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {health.topViolated.map((item) => (
                          <tr key={item.ruleId}>
                            <td className="py-2">
                              <span className="font-mono font-semibold text-slate-900">
                                {item.ruleId}
                              </span>
                              <div className="text-xs text-slate-500">{item.title}</div>
                            </td>
                            <td className="py-2 text-xs text-slate-600">
                              {item.module ? MODULE_LABELS[item.module] : "—"}
                            </td>
                            <td className="py-2 text-right font-medium">
                              {item.failedCount}/{item.totalChecks}
                            </td>
                            <td className="py-2 text-right font-semibold text-red-700">
                              {item.failRate}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-5">
                  <h2 className="mb-3 text-base font-bold text-slate-900">
                    Vi phạm ghi nhận gần nhất
                  </h2>
                  {health.recentAlerts.length === 0 ? (
                    <p className="py-6 text-center text-sm text-slate-500">
                      Chưa có cảnh báo gần đây.
                    </p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {health.recentAlerts.map((a, idx) => (
                        <div
                          key={`${a.ruleId}-${a.createdAt}-${idx}`}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-slate-900">{a.ruleId}</span>
                            <span className="text-slate-400">{fmtDate(a.createdAt)}</span>
                          </div>
                          <p className="mt-1 text-slate-700">{a.message}</p>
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
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <select
              value={auditTargetType}
              onChange={(e) => setAuditTargetType(e.target.value as RuleAuditTarget | "")}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">Tất cả đối tượng</option>
              <option value="rule">Quy tắc (Rule)</option>
              <option value="phrase_group">Nhóm từ điển</option>
            </select>
            <input
              type="text"
              value={auditSearchKey}
              onChange={(e) => setAuditSearchKey(e.target.value)}
              placeholder="Lọc theo mã đối tượng (VD: outline:outline:OL-01 hoặc banned)..."
              className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <span className="text-xs text-slate-500">Tổng: {auditTotal} bản ghi</span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[820px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <th className="px-4 py-3">Thời gian &amp; Người sửa</th>
                  <th className="px-4 py-3">Hành động &amp; Đối tượng</th>
                  <th className="px-4 py-3">Thay đổi (Trước → Sau)</th>
                  <th className="px-4 py-3">Lý do</th>
                  <th className="px-4 py-3 text-right">Hoàn tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Đang tải Audit Log...
                    </td>
                  </tr>
                ) : auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Chưa có thay đổi nào được ghi nhận. Mọi thao tác sửa rule hoặc từ điển đều sẽ được lưu tại đây.
                    </td>
                  </tr>
                ) : (
                  auditLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 align-top">
                        <div className="font-medium text-slate-900">{log.actor}</div>
                        <div className="text-xs text-slate-500">
                          #{log.id} · {fmtDate(log.createdAt)}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-top">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${ACTION_META[log.action].cls}`}
                        >
                          {ACTION_META[log.action].label}
                        </span>
                        <div className="mt-1 font-mono text-xs text-slate-700">{log.targetKey}</div>
                      </td>
                      <td className="max-w-sm px-4 py-3 align-top text-xs">
                        <div className="text-slate-500">
                          Trước: <span className="text-slate-700">{summarizeSnapshot(log.before)}</span>
                        </div>
                        <div className="mt-0.5 text-slate-500">
                          Sau: <span className="font-medium text-slate-900">{summarizeSnapshot(log.after)}</span>
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3 align-top text-xs text-slate-700">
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
                            className="rounded-lg border border-purple-200 bg-purple-50 px-3 py-1 text-xs font-medium text-purple-800 hover:bg-purple-100"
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
        </div>
      )}

      {/* TAB 5: TRỢ LÝ KIỂM THỬ RULE */}
      {tab === "playground" && (
        <RulePlaygroundChat
          rules={rules}
          phrases={phrases}
          initialRuleKey={playgroundRuleKey}
          onAppliedChange={async () => {
            await Promise.all([loadRules(), loadPhrases()]);
          }}
          onError={(msg) => setError(msg)}
          onToast={(msg) => showToast(msg)}
        />
      )}

      {/* MODAL: SỬA RULE */}
      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold text-slate-900">
                  Chỉnh sửa Rule {editingRule.id}
                </h3>
                <p className="text-xs text-slate-500">
                  {MODULE_LABELS[editingRule.module]} · {editingRule.step} · {editingRule.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="text-slate-400 hover:text-slate-700"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 flex flex-col gap-4">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
                <input
                  type="checkbox"
                  checked={editEnabled}
                  onChange={(e) => setEditEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300"
                />
                Kích hoạt rule này khi kiểm tra tự động
              </label>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Mức độ xử lý (mặc định: {editingRule.defaultLevel})
                </label>
                <select
                  value={editLevel}
                  onChange={(e) => setEditLevel(e.target.value as ManagedRuleLevel)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="H">H · Chặn cứng (Hard stop)</option>
                  <option value="B">B · Bắt buộc sửa (Blocking)</option>
                  <option value="W">W · Cảnh báo (Warning)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Ghi chú rà soát định kỳ (tùy chọn)
                </label>
                <textarea
                  rows={2}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="VD: Đã hạ xuống W trong kỳ T12 để theo dõi thêm..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Lý do thay đổi (bắt buộc cho Audit Log) *
                </label>
                <input
                  type="text"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="Nhập lý do rõ ràng (tối thiểu 5 ký tự)..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="mt-5 flex flex-wrap justify-end gap-2">
              {editingRule.hasOverride && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleResetRule()}
                  className="mr-auto rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Khôi phục mặc định
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSaveRule()}
                className="rounded-lg bg-navy px-4 py-2 text-sm font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                {saving ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ROLLBACK AUDIT LOG */}
      {rollbackLog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">
              Hoàn tác thay đổi #{rollbackLog.id}
            </h3>
            <p className="mt-1 text-xs text-slate-600">
              Đối tượng: <code>{rollbackLog.targetKey}</code>
            </p>
            <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700">
              Khôi phục về trạng thái trước đó:{" "}
              <strong>{summarizeSnapshot(rollbackLog.before)}</strong>
            </div>
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Lý do hoàn tác (bắt buộc) *
              </label>
              <input
                type="text"
                value={rollbackReason}
                onChange={(e) => setRollbackReason(e.target.value)}
                placeholder="Nhập lý do hoàn tác..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRollbackLog(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm text-slate-700 hover:bg-slate-100"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmRollback()}
                className="rounded-lg bg-purple-700 px-4 py-2 text-sm font-medium text-white hover:bg-purple-800 disabled:opacity-50"
              >
                {saving ? "Đang hoàn tác..." : "Xác nhận Rollback"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

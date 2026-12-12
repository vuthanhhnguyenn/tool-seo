"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ManagedRuleSchema,
  PhraseGroupDtoSchema,
  RulePlaygroundChatResponseSchema,
  RuleStressTestResponseSchema,
  type ManagedRule,
  type ManagedRuleLevel,
  type PhraseGroupDto,
  type RuleModule,
  type RulePlaygroundActionProposal,
  type RulePlaygroundScope,
  type RulePlaygroundSuite,
  type RuleSandboxResult,
  type RuleStressTestResponse,
} from "@seo/shared";
import { callBe, errorMessage } from "@/lib/be-client";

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

type ChatItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  isError?: boolean;
  sandbox?: RuleSandboxResult | null;
  stressTest?: RuleStressTestResponse | null;
  proposals?: RulePlaygroundActionProposal[];
};

const SUITE_LABELS: Record<RulePlaygroundSuite, string> = {
  article: "Toàn bộ rule Viết bài",
  outline: "Toàn bộ rule Dàn ý",
  competitor: "Toàn bộ rule Nghiên cứu đối thủ",
};

export function RulePlaygroundChat({
  rules,
  phrases,
  initialRuleKey,
  onAppliedChange,
  onError,
  onToast,
}: {
  rules: ManagedRule[];
  phrases: PhraseGroupDto[];
  initialRuleKey?: string | null;
  onAppliedChange: () => Promise<void>;
  onError: (msg: string) => void;
  onToast: (msg: string) => void;
}) {
  const defaultRuleKey = useMemo(() => {
    if (initialRuleKey && rules.some((r) => r.key === initialRuleKey)) {
      return initialRuleKey;
    }
    return (
      rules.find((r) => r.key === "article:source:G-01")?.key ??
      rules.find((r) => r.module === "article")?.key ??
      rules[0]?.key ??
      ""
    );
  }, [initialRuleKey, rules]);

  const [mode, setMode] = useState<"single" | "suite">("single");
  const [selectedRuleKey, setSelectedRuleKey] = useState<string>(defaultRuleKey);
  const [ruleSearch, setRuleSearch] = useState("");
  const [suite, setSuite] = useState<RulePlaygroundSuite>("article");

  // Advanced test context
  const [focusKeyword, setFocusKeyword] = useState("hộp carton đóng hàng");
  const [facts, setFacts] = useState(
    "Xưởng Hupuna sản xuất hộp carton 3 lớp, 5 lớp theo kích thước yêu cầu.",
  );
  const [competitorSample, setCompetitorSample] = useState("");

  // Chat state
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const [input, setInput] = useState("");
  const [runSandbox, setRunSandbox] = useState(true);
  const [busy, setBusy] = useState<"chat" | "stress" | null>(null);
  const [appliedKeys, setAppliedKeys] = useState<Record<string, boolean>>({});
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement | null>(null);

  // Sync when user clicks "Kiểm thử" from Rules list
  useEffect(() => {
    if (initialRuleKey && rules.some((r) => r.key === initialRuleKey)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMode("single");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedRuleKey(initialRuleKey);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessages([]);
    }
  }, [initialRuleKey, rules]);

  // Ensure a valid selection once rules finish loading
  useEffect(() => {
    if (!selectedRuleKey && defaultRuleKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSelectedRuleKey(defaultRuleKey);
    }
  }, [selectedRuleKey, defaultRuleKey]);

  useEffect(() => {
    if (threadRef.current) {
      threadRef.current.scrollTop = threadRef.current.scrollHeight;
    }
  }, [messages, busy]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        MODULE_LABELS[r.module].toLowerCase().includes(q),
    );
  }, [rules, ruleSearch]);

  const activeRule = useMemo(
    () => rules.find((r) => r.key === selectedRuleKey) ?? null,
    [rules, selectedRuleKey],
  );

  const currentScope: RulePlaygroundScope = useMemo(
    () =>
      mode === "single"
        ? { mode: "single", ruleKey: selectedRuleKey }
        : { mode: "suite", suite },
    [mode, selectedRuleKey, suite],
  );

  const scopeLabel =
    mode === "single"
      ? activeRule
        ? `${activeRule.id} · ${activeRule.title}`
        : "Chưa chọn rule"
      : SUITE_LABELS[suite];

  async function sendChat(text: string, forceRunSandbox = runSandbox) {
    const trimmed = text.trim();
    if (!trimmed || busy) return;
    if (mode === "single" && !selectedRuleKey) {
      onError("Vui lòng chọn 1 rule ở cột bên trái trước khi kiểm thử.");
      return;
    }

    const userItem: ChatItem = {
      id: `u-${Date.now()}`,
      role: "user",
      content: trimmed,
    };
    const nextHistory = [...messages, userItem]
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userItem]);
    setInput("");
    setBusy("chat");

    try {
      const res = await callBe(
        RulePlaygroundChatResponseSchema,
        "rules/manage/playground/chat",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            scope: currentScope,
            message: trimmed,
            runSandbox: forceRunSandbox,
            context: { focusKeyword, facts, competitorSample },
            history: nextHistory.slice(0, -1),
          }),
        },
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          content: res.reply,
          sandbox: res.sandbox,
          proposals: res.proposals,
        },
      ]);
    } catch (cause) {
      const msg = errorMessage(cause);
      onError(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          isError: true,
          content: `Không gọi được API kiểm thử: ${msg}`,
        },
      ]);
    } finally {
      setBusy(null);
    }
  }

  async function runAutoStressTest() {
    if (busy) return;
    if (mode === "single" && !selectedRuleKey) {
      onError("Vui lòng chọn 1 rule ở cột bên trái trước khi chạy Stress-Test.");
      return;
    }
    setMessages((prev) => [
      ...prev,
      {
        id: `u-stress-${Date.now()}`,
        role: "user",
        content: `🧪 Chạy Auto Stress-Test (5 mẫu tự động) để kiểm chứng độ chuẩn của ${scopeLabel}`,
      },
    ]);
    setBusy("stress");
    try {
      const res = await callBe(
        RuleStressTestResponseSchema,
        "rules/manage/playground/stress-test",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            scope: currentScope,
            context: { focusKeyword, facts, competitorSample },
          }),
        },
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `a-stress-${Date.now()}`,
          role: "assistant",
          content: res.analysis,
          stressTest: res,
          proposals: res.proposals,
        },
      ]);
    } catch (cause) {
      const msg = errorMessage(cause);
      onError(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          isError: true,
          content: `Không gọi được API kiểm thử: ${msg}`,
        },
      ]);
    } finally {
      setBusy(null);
    }
  }

  async function applyProposal(
    msgId: string,
    idx: number,
    proposal: RulePlaygroundActionProposal,
  ) {
    const key = `${msgId}-${idx}`;
    setApplyingKey(key);
    try {
      if (
        (proposal.type === "add_phrase" || proposal.type === "remove_phrase") &&
        proposal.phraseGroupKey &&
        proposal.phrase
      ) {
        const group = phrases.find((g) => g.key === proposal.phraseGroupKey);
        if (!group) {
          onError(`Không tìm thấy nhóm từ điển "${proposal.phraseGroupKey}".`);
          return;
        }
        const phraseVal = proposal.phrase.trim();
        const nextItems =
          proposal.type === "add_phrase"
            ? group.items.some((x) => x.toLowerCase() === phraseVal.toLowerCase())
              ? group.items
              : [...group.items, phraseVal]
            : group.items.filter((x) => x.toLowerCase() !== phraseVal.toLowerCase());

        await callBe(
          PhraseGroupDtoSchema,
          `rules/manage/phrases/${encodeURIComponent(group.key)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              items: nextItems,
              reason: proposal.reason,
            }),
          },
        );
        onToast(
          `Đã ${proposal.type === "add_phrase" ? "thêm" : "xóa"} "${phraseVal}" ở nhóm "${group.label}" và ghi Audit Log.`,
        );
      } else if (proposal.type === "update_rule" && proposal.ruleKey) {
        await callBe(
          ManagedRuleSchema,
          `rules/manage/rules/${encodeURIComponent(proposal.ruleKey)}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ...(typeof proposal.enabled === "boolean"
                ? { enabled: proposal.enabled }
                : {}),
              ...(proposal.level ? { level: proposal.level } : {}),
              reason: proposal.reason,
            }),
          },
        );
        onToast(`Đã cập nhật rule ${proposal.ruleKey} và ghi Audit Log.`);
      }
      setAppliedKeys((prev) => ({ ...prev, [key]: true }));
      await onAppliedChange();
    } catch (cause) {
      onError(errorMessage(cause));
    } finally {
      setApplyingKey(null);
    }
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* LEFT PANEL: Scope & Rule Inspector */}
      <aside className="flex flex-col gap-3 lg:col-span-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              Phạm vi kiểm thử
            </h2>
            <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
              Sandbox · Không ghi bẩn log
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode("single");
                setMessages([]);
              }}
              className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                mode === "single"
                  ? "bg-navy text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              1 Rule cụ thể
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("suite");
                setMessages([]);
              }}
              className={`rounded-md px-2.5 py-1.5 font-medium transition ${
                mode === "suite"
                  ? "bg-navy text-white shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Cả bộ Rule
            </button>
          </div>

          {mode === "single" ? (
            <div className="space-y-2">
              <input
                type="text"
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
                placeholder="Lọc nhanh mã rule (VD: G-01, WR-12, OL-01)..."
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
              />
              <select
                aria-label="Chọn rule muốn kiểm tra"
                value={selectedRuleKey}
                onChange={(e) => {
                  setSelectedRuleKey(e.target.value);
                  setMessages([]);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                {filteredRules.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.id} · {r.title} ({MODULE_LABELS[r.module]})
                  </option>
                ))}
              </select>

              {activeRule && (
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono font-bold text-slate-900">
                      {activeRule.id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          activeRule.enabled
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-slate-200 text-slate-600"
                        }`}
                      >
                        {activeRule.enabled ? "Đang bật" : "Đã tắt"}
                      </span>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-xs font-medium ${LEVEL_META[activeRule.level].cls}`}
                      >
                        {LEVEL_META[activeRule.level].label}
                      </span>
                    </div>
                  </div>
                  <div className="font-semibold text-slate-900">
                    {activeRule.title}
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    {activeRule.description}
                  </p>
                  <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-xs text-slate-500">
                    <span>
                      Module: <strong className="text-slate-700">{MODULE_LABELS[activeRule.module]}</strong>
                    </span>
                    <span>
                      {activeRule.stats.totalChecks > 0
                        ? `Pass ${activeRule.stats.passRate}% (${activeRule.stats.totalChecks} lượt)`
                        : "Chưa có lượt chạy"}
                    </span>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              <label className="block text-xs text-slate-500">
                Chọn bộ rule kiểm thử cùng lúc
              </label>
              <select
                aria-label="Chọn bộ rule"
                value={suite}
                onChange={(e) => {
                  setSuite(e.target.value as RulePlaygroundSuite);
                  setMessages([]);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
              >
                <option value="article">Toàn bộ rule Viết bài (surface + style + structure + source)</option>
                <option value="outline">Toàn bộ rule Dàn ý (outline)</option>
                <option value="competitor">Toàn bộ rule Nghiên cứu đối thủ (review)</option>
              </select>
              <p className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-600">
                Chế độ này chạy <strong>cả bộ rule thật</strong> trên đoạn văn bạn gửi để phát hiện mọi lỗi cùng lúc.
              </p>
            </div>
          )}

          {/* Optional Advanced Context */}
          <details className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
            <summary className="cursor-pointer font-medium text-slate-800">
              Ngữ cảnh test nâng cao (tùy chọn)
            </summary>
            <div className="mt-2.5 space-y-2">
              <label className="block space-y-1">
                <span className="text-slate-500">Từ khóa chính</span>
                <input
                  type="text"
                  value={focusKeyword}
                  onChange={(e) => setFocusKeyword(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500">
                  Thông tin Hupuna cho phép (facts — dùng test rule G-01)
                </span>
                <textarea
                  rows={2}
                  value={facts}
                  onChange={(e) => setFacts(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500">
                  Đoạn bài đối thủ mẫu (tùy chọn — dùng test trùng lặp WR-18)
                </span>
                <textarea
                  rows={2}
                  value={competitorSample}
                  onChange={(e) => setCompetitorSample(e.target.value)}
                  placeholder="Dán đoạn văn đối thủ nếu muốn test chống trùng lặp..."
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                />
              </label>
            </div>
          </details>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-4 text-xs shadow-sm space-y-1.5">
          <div className="font-semibold text-slate-900">
            Cơ chế Hybrid (không đoán bừa)
          </div>
          <ol className="list-decimal space-y-1 pl-4 text-slate-600">
            <li>
              <strong className="text-slate-800">Rule Engine thật</strong> chạy
              trước trên đoạn văn bạn dán (theo đúng cấu hình &amp; từ điển hiện
              hành).
            </li>
            <li>
              <strong className="text-slate-800">Trợ lý AI</strong> đọc kết quả
              thật để giải thích, viết lại mẫu đạt chuẩn hoặc chỉ ra chỗ lọt
              lưới.
            </li>
            <li>
              Khi cần chỉnh, bấm{" "}
              <strong className="text-slate-800">Áp dụng &amp; ghi Audit Log</strong>{" "}
              ngay trong chat.
            </li>
          </ol>
        </section>
      </aside>

      {/* RIGHT PANEL: Chat Thread & Composer */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm lg:col-span-8">
        {/* Chat Header + Quick Actions */}
        <div className="border-b border-slate-200 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Trợ lý kiểm thử Rule ·{" "}
                <span className="text-indigo-700">{scopeLabel}</span>
              </h2>
              <p className="text-xs text-slate-500">
                Dán đoạn văn/tiêu đề để chạy rule thật, hoặc trao đổi trực tiếp
                để rà soát và tinh chỉnh rule.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMessages([])}
              disabled={busy !== null}
              className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-40"
            >
              Làm mới hội thoại
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAutoStressTest()}
              className="rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-50"
            >
              🧪 Auto Stress-Test (5 mẫu)
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void sendChat(
                  "Trong thời đại ngày nay, hộp carton Hupuna giá chỉ 2.500đ, cam kết freeship và là giải pháp hoàn hảo số 1 thị trường.",
                  true,
                )
              }
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700 hover:border-slate-400 disabled:opacity-50"
            >
              ✍️ Test câu vi phạm mẫu
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void sendChat(
                  "Giải thích ngắn gọn cách rule này đang bắt lỗi và trường hợp nào dễ bị lọt lưới hoặc bắt nhầm?",
                  false,
                )
              }
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700 hover:border-slate-400 disabled:opacity-50"
            >
              ❓ Giải thích cách rule bắt lỗi
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() =>
                void sendChat(
                  "Dựa trên từ điển hiện tại và đặc thù ngành bao bì Hupuna, gợi ý cách tối ưu rule này giúp tôi.",
                  false,
                )
              }
              className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-slate-700 hover:border-slate-400 disabled:opacity-50"
            >
              🔧 Gợi ý tối ưu rule
            </button>
          </div>
        </div>

        {/* Thread */}
        <div
          ref={threadRef}
          className="flex min-h-[380px] max-h-[560px] flex-1 flex-col gap-3.5 overflow-y-auto bg-slate-50/40 p-4"
        >
          {messages.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-2">
              <p className="font-semibold text-slate-900">
                Xin chào! Bạn đang kiểm thử{" "}
                <span className="text-indigo-700">{scopeLabel}</span>.
              </p>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  <strong>Dán 1 đoạn văn / tiêu đề / dàn ý</strong> xuống ô bên
                  dưới để chạy trực tiếp qua <strong>Rule Engine thật</strong>.
                </li>
                <li>
                  Bấm <strong>🧪 Auto Stress-Test (5 mẫu)</strong> để AI tự tạo
                  3 câu vi phạm (gồm biến thể) + 2 câu hợp lệ rồi chạy rule thật
                  chấm xem rule có lọt lưới hay bắt nhầm không.
                </li>
                <li>
                  Hỏi đáp tự nhiên bất kỳ câu hỏi nào — nếu phát hiện thiếu từ
                  cấm hoặc mức độ chưa hợp lý, trợ lý sẽ đưa nút{" "}
                  <strong>Áp dụng &amp; ghi Audit Log</strong> ngay tại đây.
                </li>
              </ul>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={
                    msg.role === "user"
                      ? "max-w-[85%] rounded-2xl rounded-br-sm bg-navy px-3.5 py-2.5 text-xs text-white shadow-xs"
                      : msg.isError
                        ? "max-w-[94%] rounded-2xl rounded-bl-sm border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 shadow-xs"
                        : "max-w-[94%] rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-4 py-3 text-xs text-slate-800 shadow-xs space-y-2.5"
                  }
                >
                  {/* Real Sandbox Card */}
                  {msg.sandbox && (
                    <div
                      className={`rounded-lg border p-2.5 space-y-1.5 ${
                        !msg.sandbox.supported
                          ? "border-slate-200 bg-slate-50"
                          : msg.sandbox.findings.length > 0
                            ? "border-red-200 bg-red-50/70"
                            : "border-emerald-200 bg-emerald-50/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`font-semibold ${
                            !msg.sandbox.supported
                              ? "text-slate-700"
                              : msg.sandbox.findings.length > 0
                                ? "text-red-700"
                                : "text-emerald-800"
                          }`}
                        >
                          {!msg.sandbox.supported
                            ? "ℹ️ Sandbox văn bản không áp dụng trực tiếp"
                            : msg.sandbox.findings.length > 0
                              ? `❌ BỊ BẮT BỞI RULE ENGINE THẬT (${msg.sandbox.findings.length} lỗi)`
                              : "✅ ĐẠT CHUẨN RULE ENGINE THẬT (0 lỗi)"}
                        </span>
                        {msg.sandbox.checkedRuleIds.length > 0 && (
                          <span className="font-mono text-xs text-slate-500">
                            Đã chạy {msg.sandbox.checkedRuleIds.length} rule
                          </span>
                        )}
                      </div>
                      {msg.sandbox.note && (
                        <p className="text-xs text-slate-600">
                          {msg.sandbox.note}
                        </p>
                      )}
                      {msg.sandbox.findings.length > 0 && (
                        <ul className="space-y-1">
                          {msg.sandbox.findings.slice(0, 8).map((f, i) => (
                            <li
                              key={`${f.ruleId}-${i}`}
                              className="rounded bg-white px-2 py-1 text-xs text-slate-800"
                            >
                              <span className="font-mono font-bold text-red-700">
                                [{f.ruleId} · {f.level}]
                              </span>{" "}
                              {f.message}
                              {f.quote && (
                                <span className="ml-1 rounded bg-red-50 px-1 py-0.5 font-medium text-red-800">
                                  &ldquo;{f.quote}&rdquo;
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}

                  {/* Auto Stress-Test Scoreboard */}
                  {msg.stressTest && msg.stressTest.supported && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">
                          Bảng điểm Auto Stress-Test · {msg.stressTest.ruleSummary}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            msg.stressTest.matchedCount ===
                            msg.stressTest.totalCount
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }`}
                        >
                          {msg.stressTest.matchedCount}/
                          {msg.stressTest.totalCount} khớp kỳ vọng
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {msg.stressTest.cases.map((tc) => (
                          <div
                            key={tc.id}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-slate-800">
                                {tc.expected === "fail"
                                  ? "Nên chặn"
                                  : "Nên cho qua"}{" "}
                                · {tc.label}
                              </span>
                              <span
                                className={`font-semibold ${
                                  tc.matchedExpectation
                                    ? "text-emerald-700"
                                    : "text-red-700"
                                }`}
                              >
                                {tc.matchedExpectation
                                  ? tc.expected === "fail"
                                    ? "✓ Đã chặn đúng"
                                    : "✓ Cho qua đúng"
                                  : tc.expected === "fail"
                                    ? "✗ Bị lọt lưới!"
                                    : "✗ Bắt nhầm!"}
                              </span>
                            </div>
                            <p className="text-slate-600">
                              &ldquo;{tc.sampleText}&rdquo;
                            </p>
                            {tc.findings.length > 0 && (
                              <div className="text-xs text-red-700">
                                Rule bắt:{" "}
                                {tc.findings
                                  .map(
                                    (f) =>
                                      `[${f.ruleId}] ${f.message}${f.quote ? ` ("${f.quote}")` : ""}`,
                                  )
                                  .join(" · ")}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Text content */}
                  <div className="whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </div>

                  {/* 1-Click Action Proposals */}
                  {msg.proposals && msg.proposals.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {msg.proposals.map((prop, idx) => {
                        const pKey = `${msg.id}-${idx}`;
                        const done = Boolean(appliedKeys[pKey]);
                        const working = applyingKey === pKey;
                        return (
                          <div
                            key={pKey}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-indigo-50/70 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-indigo-950">
                                Đề xuất cập nhật: {prop.label}
                              </div>
                              <div className="text-xs text-indigo-800/80">
                                Lý do Audit Log: {prop.reason}
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={done || working}
                              onClick={() =>
                                void applyProposal(msg.id, idx, prop)
                              }
                              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                                done
                                  ? "border border-emerald-300 bg-emerald-50 text-emerald-800"
                                  : "bg-navy text-white hover:opacity-90 disabled:opacity-50"
                              }`}
                            >
                              {done
                                ? "✓ Đã áp dụng & ghi Log"
                                : working
                                  ? "Đang áp dụng..."
                                  : "Áp dụng & ghi Audit Log"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}

          {busy && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-xs">
                <span className="spinner" aria-hidden="true" />
                <span>
                  {busy === "stress"
                    ? "Đang tự sinh 5 mẫu Hupuna và chạy kiểm chứng qua Rule Engine thật..."
                    : "Đang chạy Rule Engine thật và tổng hợp phân tích..."}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendChat(input);
          }}
          className="border-t border-slate-200 bg-white p-3 space-y-2"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void sendChat(input);
              }
            }}
            placeholder='Dán đoạn văn cần test hoặc hỏi: "Câu này có bị bắt không? Vì sao?" (Enter để gửi, Shift+Enter xuống dòng)...'
            className="w-full resize-none rounded-lg border border-slate-300 bg-slate-50/40 px-3 py-2 text-xs text-slate-900 outline-none focus:border-navy focus:bg-white"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600">
              <input
                type="checkbox"
                checked={runSandbox}
                onChange={(e) => setRunSandbox(e.target.checked)}
              />
              <span>
                Tự động chạy <strong>Rule Engine thật</strong> trên tin nhắn gửi
                vào
              </span>
            </label>
            <button
              type="submit"
              disabled={busy !== null || !input.trim()}
              className="rounded-lg bg-navy px-4 py-1.5 font-semibold text-white hover:opacity-90 disabled:opacity-40"
            >
              Gửi &amp; Kiểm tra ↵
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

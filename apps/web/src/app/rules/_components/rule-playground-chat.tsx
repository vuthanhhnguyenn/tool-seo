"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ManagedRuleSchema,
  PhraseGroupDtoSchema,
  RulePlaygroundChatResponseSchema,
  RuleStressTestResponseSchema,
  type ManagedRule,
  type PhraseGroupDto,
  type RuleModule,
  type RulePlaygroundActionProposal,
  type RulePlaygroundScope,
  type RulePlaygroundSuite,
  type RuleSandboxResult,
  type RuleStressTestResponse,
} from "@seo/shared";
import { callBe, errorMessage } from "@/lib/be-client";
import { StatusBadge } from "../../_components/status";
import { ModelPicker } from "../../writing/_components/model-picker";
import { statusInfo } from "../../_utils/status.util";

const MODULE_LABELS: Record<RuleModule, string> = {
  keyword_research: "Nghiên cứu từ khóa",
  competitor_research: "Nghiên cứu đối thủ",
  outline: "Dàn ý",
  article: "Viết bài",
  export_edit: "Sửa bài & Xuất HTML",
  judge: "AI Judge",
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
      setSelectedRuleKey(initialRuleKey);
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
        content: `Chạy Auto Stress-Test (5 mẫu tự động) để kiểm chứng độ chuẩn của ${scopeLabel}`,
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
        <section className="card space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-text">
              Phạm vi kiểm thử
            </h2>
            <span className="rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-medium text-muted">
              Sandbox · Không ghi bẩn log
            </span>
          </div>

          <div className="segmented">
            <button
              type="button"
              onClick={() => {
                setMode("single");
                setMessages([]);
              }}
              aria-pressed={mode === "single"}
            >
              1 Rule cụ thể
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("suite");
                setMessages([]);
              }}
              aria-pressed={mode === "suite"}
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
                className="field"
              />
              <select
                aria-label="Chọn rule muốn kiểm tra"
                value={selectedRuleKey}
                onChange={(e) => {
                  setSelectedRuleKey(e.target.value);
                  setMessages([]);
                }}
                className="field"
              >
                {filteredRules.map((r) => (
                  <option key={r.key} value={r.key}>
                    {r.id} · {r.title} ({MODULE_LABELS[r.module]})
                  </option>
                ))}
              </select>

              {activeRule && (
                <div className="rounded-lg border border-line bg-raised p-3 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono font-semibold text-text">
                      {activeRule.id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          activeRule.enabled
                            ? "bg-ok/8 text-ok"
                            : "bg-line text-muted"
                        }`}
                      >
                        {activeRule.enabled ? "Đang bật" : "Đã tắt"}
                      </span>
                      <StatusBadge {...statusInfo("rule", activeRule.level)} />
                    </div>
                  </div>
                  <div className="font-semibold text-text">
                    {activeRule.title}
                  </div>
                  <p className="text-muted leading-relaxed">
                    {activeRule.description}
                  </p>
                  <div className="flex items-center justify-between border-t border-line pt-2 text-xs text-muted">
                    <span>
                      Module: <strong className="text-text">{MODULE_LABELS[activeRule.module]}</strong>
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
              <label className="block text-xs text-muted">
                Chọn bộ rule kiểm thử cùng lúc
              </label>
              <select
                aria-label="Chọn bộ rule"
                value={suite}
                onChange={(e) => {
                  setSuite(e.target.value as RulePlaygroundSuite);
                  setMessages([]);
                }}
                className="field"
              >
                <option value="article">Toàn bộ rule Viết bài (surface + style + structure + source)</option>
                <option value="outline">Toàn bộ rule Dàn ý (outline)</option>
                <option value="competitor">Toàn bộ rule Nghiên cứu đối thủ (review)</option>
              </select>
              <p className="rounded-lg border border-line bg-raised p-2.5 text-xs text-muted">
                Chế độ này chạy <strong>cả bộ rule thật</strong> trên đoạn văn bạn gửi để phát hiện mọi lỗi cùng lúc.
              </p>
            </div>
          )}

          {/* Optional Advanced Context */}
          <details className="rounded-lg border border-line bg-raised p-3 text-xs">
            <summary className="cursor-pointer font-medium text-text">
              Ngữ cảnh test nâng cao (tùy chọn)
            </summary>
            <div className="mt-2.5 space-y-2">
              <label className="block space-y-1">
                <span className="text-muted">Từ khóa chính</span>
                <input
                  type="text"
                  value={focusKeyword}
                  onChange={(e) => setFocusKeyword(e.target.value)}
                  className="field"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-muted">
                  Thông tin Hupuna cho phép (facts — dùng test rule G-01)
                </span>
                <textarea
                  rows={2}
                  value={facts}
                  onChange={(e) => setFacts(e.target.value)}
                  className="field"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-muted">
                  Đoạn bài đối thủ mẫu (tùy chọn — dùng test trùng lặp WR-18)
                </span>
                <textarea
                  rows={2}
                  value={competitorSample}
                  onChange={(e) => setCompetitorSample(e.target.value)}
                  placeholder="Dán đoạn văn đối thủ nếu muốn test chống trùng lặp..."
                  className="field"
                />
              </label>
            </div>
          </details>
        </section>

        <section className="card text-xs space-y-1.5">
          <div className="font-semibold text-text">
            Cơ chế Hybrid (không đoán bừa)
          </div>
          <ol className="list-decimal space-y-1 pl-4 text-muted">
            <li>
              <strong className="text-text">Rule Engine thật</strong> chạy
              trước trên đoạn văn bạn dán (theo đúng cấu hình &amp; từ điển hiện
              hành).
            </li>
            <li>
              <strong className="text-text">Trợ lý AI</strong> đọc kết quả
              thật để giải thích, viết lại mẫu đạt chuẩn hoặc chỉ ra chỗ lọt
              lưới.
            </li>
            <li>
              Khi cần chỉnh, bấm{" "}
              <strong className="text-text">Áp dụng &amp; ghi Audit Log</strong>{" "}
              ngay trong chat.
            </li>
          </ol>
        </section>
      </aside>

      {/* RIGHT PANEL: Chat Thread & Composer */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-line bg-surface lg:col-span-8">
        {/* Chat Header + Quick Actions */}
        <div className="border-b border-line p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-text">
                Trợ lý kiểm thử Rule ·{" "}
                <span className="text-accent">{scopeLabel}</span>
              </h2>
              <p className="text-xs text-muted">
                Dán đoạn văn/tiêu đề để chạy rule thật, hoặc trao đổi trực tiếp
                để rà soát và tinh chỉnh rule.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMessages([])}
              disabled={busy !== null}
              className="btn btn-sm"
            >
              Làm mới hội thoại
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5 text-xs">
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void runAutoStressTest()}
              className="rounded-full border border-line bg-raised px-3 py-1 text-text hover:border-accent disabled:opacity-50"
            >
              Tự kiểm 5 mẫu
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
              className="rounded-full border border-line bg-raised px-3 py-1 text-text hover:border-accent disabled:opacity-50"
            >
              Test câu vi phạm mẫu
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
              className="rounded-full border border-line bg-raised px-3 py-1 text-text hover:border-accent disabled:opacity-50"
            >
              Giải thích cách rule bắt lỗi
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
              className="rounded-full border border-line bg-raised px-3 py-1 text-text hover:border-accent disabled:opacity-50"
            >
              Gợi ý tối ưu rule
            </button>
          </div>
        </div>

        {/* Thread */}
        <div
          ref={threadRef}
          className="flex min-h-[380px] max-h-[560px] flex-1 flex-col gap-3.5 overflow-y-auto bg-raised p-4"
        >
          {messages.length === 0 ? (
            <div className="card text-xs text-muted space-y-2">
              <p className="font-semibold text-text">
                Xin chào! Bạn đang kiểm thử{" "}
                <span className="text-accent">{scopeLabel}</span>.
              </p>
              <ul className="list-disc space-y-1 pl-4">
                <li>
                  <strong>Dán 1 đoạn văn / tiêu đề / dàn ý</strong> xuống ô bên
                  dưới để chạy trực tiếp qua <strong>Rule Engine thật</strong>.
                </li>
                <li>
                  Bấm <strong>Tự kiểm 5 mẫu</strong> để AI tự tạo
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
                      ? "max-w-[85%] rounded-2xl rounded-br-sm bg-accent px-3.5 py-2.5 text-xs text-on-accent "
                      : msg.isError
                        ? "max-w-[94%] rounded-2xl rounded-bl-sm border border-danger/25 bg-danger/8 px-4 py-3 text-xs text-danger "
                        : "max-w-[94%] rounded-2xl rounded-bl-sm border border-line bg-surface px-4 py-3 text-xs text-text space-y-2.5"
                  }
                >
                  {/* Real Sandbox Card */}
                  {msg.sandbox && (
                    <div
                      className={`rounded-lg border p-2.5 space-y-1.5 ${
                        !msg.sandbox.supported
                          ? "border-line bg-raised"
                          : msg.sandbox.findings.length > 0
                            ? "border-danger/25 bg-danger/8"
                            : "border-ok/25 bg-ok/8"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`font-semibold ${
                            !msg.sandbox.supported
                              ? "text-text"
                              : msg.sandbox.findings.length > 0
                                ? "text-danger"
                                : "text-ok"
                          }`}
                        >
                          {!msg.sandbox.supported
                            ? "ℹ️ Sandbox văn bản không áp dụng trực tiếp"
                            : msg.sandbox.findings.length > 0
                              ? `BỊ BẮT BỞI RULE ENGINE THẬT (${msg.sandbox.findings.length} lỗi)`
                              : "ĐẠT CHUẨN RULE ENGINE THẬT (0 lỗi)"}
                        </span>
                        {msg.sandbox.checkedRuleIds.length > 0 && (
                          <span className="font-mono text-xs text-muted">
                            Đã chạy {msg.sandbox.checkedRuleIds.length} rule
                          </span>
                        )}
                      </div>
                      {msg.sandbox.note && (
                        <p className="text-xs text-muted">
                          {msg.sandbox.note}
                        </p>
                      )}
                      {msg.sandbox.findings.length > 0 && (
                        <ul className="space-y-1">
                          {msg.sandbox.findings.slice(0, 8).map((f, i) => (
                            <li
                              key={`${f.ruleId}-${i}`}
                              className="rounded bg-surface px-2 py-1 text-xs text-text"
                            >
                              <span className="font-mono font-semibold text-danger">
                                [{f.ruleId}] <StatusBadge {...statusInfo("rule", f.level)} />
                              </span>{" "}
                              {f.message}
                              {f.quote && (
                                <span className="ml-1 rounded bg-danger/8 px-1 py-0.5 font-medium text-danger">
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
                    <div className="rounded-lg border border-line bg-raised p-3 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-text">
                          Bảng điểm Auto Stress-Test · {msg.stressTest.ruleSummary}
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            msg.stressTest.matchedCount ===
                            msg.stressTest.totalCount
                              ? "bg-ok/8 text-ok"
                              : "bg-warn/8 text-warn"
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
                            className="rounded-lg border border-line bg-surface px-2.5 py-2 text-xs space-y-1"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-text">
                                {tc.expected === "fail"
                                  ? "Nên chặn"
                                  : "Nên cho qua"}{" "}
                                · {tc.label}
                              </span>
                              <span
                                className={`font-semibold ${
                                  tc.matchedExpectation
                                    ? "text-ok"
                                    : "text-danger"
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
                            <p className="text-muted">
                              &ldquo;{tc.sampleText}&rdquo;
                            </p>
                            {tc.findings.length > 0 && (
                              <div className="text-xs text-danger">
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
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/25 bg-accent/8 px-3 py-2"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold text-accent">
                                Đề xuất cập nhật: {prop.label}
                              </div>
                              <div className="text-xs text-accent">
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
                                  ? "border border-ok/25 bg-ok/8 text-ok"
                                  : "bg-accent text-on-accent hover:opacity-90 disabled:opacity-50"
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
              <div className="inline-flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2.5 text-xs text-muted ">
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
          className="border-t border-line bg-surface p-3 space-y-2"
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
            className="field resize-none"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 text-muted">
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
            <span className="flex items-center gap-2">
              <ModelPicker compact disabled={busy !== null} />
              <button
                type="submit"
                disabled={busy !== null || !input.trim()}
                className="btn btn-primary"
              >
                Gửi &amp; Kiểm tra
              </button>
            </span>
          </div>
        </form>
      </section>
    </div>
  );
}

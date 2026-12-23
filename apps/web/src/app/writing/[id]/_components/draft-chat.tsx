"use client"; // Conversational AI assistant for Q&A and partial-patch editing of the written draft

import { DraftChatResponseSchema, type DraftDoc, type RuleReportDto } from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, primary, Problem } from "../../../_components/ui";
import { ModelPicker, readStoredAiModel, useMyClaude } from "../../_components/model-picker";

const QUICK = [
  "Đánh giá bài này đã chuẩn SEO & tự nhiên chưa?",
  "Viết lại Mở bài (Sapo) cuốn hút hơn",
  "Sửa các lỗi đang báo ở bảng Kiểm tra",
  "Chỉnh giọng văn tự nhiên, bớt lặp từ",
];

type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposal?: DraftDoc | null;
  report?: RuleReportDto | null;
  asked?: DraftDoc;
  status?: "pending" | "applied" | "dismissed";
};

type ChangeItem = { field: string; before: string; after: string };
type ChangeGroup = { key: string; title: string; items: ChangeItem[] };

function renderInlineBold(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold text-text">
        {part.slice(2, -2)}
      </strong>
    ) : (
      part
    ),
  );
}

function ChatReplyText({ content }: { content: string }) {
  const blocks = content.replace(/\r\n/g, "\n").split(/\n{2,}/).filter((b) => b.trim());
  return (
    <div className="flex flex-col gap-2">
      {blocks.map((block, bi) => {
        const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
        const isList = lines.length > 0 && lines.every((l) => /^([-•*]|\d+\.)\s+/.test(l));
        if (isList) {
          return (
            <ul key={bi} className="flex flex-col gap-1.5 pl-4 list-disc">
              {lines.map((line, li) => (
                <li key={li}>{renderInlineBold(line.replace(/^([-•*]|\d+\.)\s+/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <div key={bi} className="flex flex-col gap-1">
            {lines.map((line, li) => (
              <p key={li}>{renderInlineBold(line)}</p>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function diffDraftGroups(before: DraftDoc, after: DraftDoc): ChangeGroup[] {
  const b = before.draft;
  const a = after.draft;
  const groups: ChangeGroup[] = [];

  const metaItems: ChangeItem[] = [];
  if (a.title.trim() !== b.title.trim()) metaItems.push({ field: "Title SEO", before: b.title, after: a.title });
  if ((a.h1 ?? "").trim() !== (b.h1 ?? "").trim()) metaItems.push({ field: "Tiêu đề H1", before: b.h1 ?? "", after: a.h1 ?? "" });
  if (a.meta.trim() !== b.meta.trim()) metaItems.push({ field: "Meta description", before: b.meta, after: a.meta });
  if (a.slug.trim() !== b.slug.trim()) metaItems.push({ field: "Slug", before: b.slug, after: a.slug });
  if (metaItems.length > 0) {
    groups.push({ key: "meta", title: "Title SEO, H1, Meta & Slug", items: metaItems });
  }

  if (a.intro.trim() !== b.intro.trim()) {
    groups.push({
      key: "intro",
      title: "Mở bài (Sapo)",
      items: [{ field: "Nội dung mở bài", before: b.intro, after: a.intro }],
    });
  }

  const maxSec = Math.max(b.sections.length, a.sections.length);
  for (let i = 0; i < maxSec; i++) {
    const bs = b.sections[i];
    const as = a.sections[i];
    if (!bs || !as) continue;
    const secItems: ChangeItem[] = [];
    if (bs.heading.trim() !== as.heading.trim()) {
      secItems.push({ field: "Tiêu đề mục", before: bs.heading, after: as.heading });
    }
    if (bs.text.trim() !== as.text.trim()) {
      secItems.push({ field: "Nội dung mục", before: bs.text, after: as.text });
    }
    if (secItems.length > 0) {
      groups.push({ key: `sec-${i}`, title: `Mục ${i + 1}: ${as.heading}`, items: secItems });
    }
  }

  const bFaq = before.faq.map((f) => `${f.question}\n${f.answer}`).join("\n---\n");
  const aFaq = after.faq.map((f) => `${f.question}\n${f.answer}`).join("\n---\n");
  if (bFaq !== aFaq) {
    groups.push({
      key: "faq",
      title: "Câu hỏi thường gặp (FAQ)",
      items: [
        {
          field: "FAQ",
          before: before.faq.map((f) => `• ${f.question}: ${f.answer}`).join("\n") || "(Trống)",
          after: after.faq.map((f) => `• ${f.question}: ${f.answer}`).join("\n") || "(Trống)",
        },
      ],
    });
  }

  return groups;
}

type Props = {
  articleId: number;
  doc: DraftDoc;
  disabled?: boolean;
  before: () => Promise<boolean>;
  accept: (proposal: DraftDoc, report: RuleReportDto | null) => void;
};

export function DraftChat({ articleId, doc, disabled, before, accept }: Props) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [target, setTarget] = useState<string>("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = useMyClaude();
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  async function send(customText?: string) {
    const content = (customText ?? text).trim();
    if (!content || busy || disabled) return;
    setBusy(true);
    setError(null);
    setText("");

    const userMsg: ChatMsg = { id: `u-${++nextIdRef.current}`, role: "user", content };
    const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.content }));
    const snapshot = doc;
    setMessages((prev) => [...prev, userMsg]);

    try {
      if (!(await before())) throw new Error("Chưa lưu được bài viết, hãy thử lại");
      const got = await callBe(
        DraftChatResponseSchema,
        `writing/articles/${articleId}/draft/chat`,
        jsonBody("POST", { message: content, history, target: target || null, aiModel: readStoredAiModel() }),
      );
      const aiMsg: ChatMsg = {
        id: `a-${++nextIdRef.current}`,
        role: "assistant",
        content: got.reply,
        proposal: got.proposal,
        report: got.report,
        asked: snapshot,
        status: got.proposal ? "pending" : undefined,
      };
      setMessages((prev) => [...prev, aiMsg]);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function applyProposal(msgId: string) {
    const msg = messages.find((m) => m.id === msgId);
    if (!msg?.proposal || !msg.asked) return;
    if (msg.asked !== doc && !window.confirm("Bạn đã sửa bài sau khi hỏi AI. Áp dụng đề xuất sẽ ghi đè các sửa đó. Tiếp tục?")) {
      return;
    }
    accept(msg.proposal, msg.report ?? null);
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, status: "applied" } : m)));
  }

  function dismissProposal(msgId: string) {
    setMessages((prev) => prev.map((m) => (m.id === msgId ? { ...m, status: "dismissed" } : m)));
  }

  return (
    <div className="flex h-[calc(100dvh-10.5rem)] min-h-[440px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      {/* Scope & Clear Bar */}
      <div className="flex items-center gap-2 border-b border-line bg-raised/40 px-3 py-2 text-xs">
        <span className="shrink-0 font-medium text-muted">Phạm vi:</span>
        <select
          className={`${field} min-w-0 flex-1 !py-1 !text-xs`}
          value={target}
          disabled={disabled}
          onChange={(e) => setTarget(e.target.value)}
        >
          <option value="">Toàn bài (Title, H1, Meta, Mở bài, Mục, FAQ)</option>
          <option value="Mở bài (Sapo)">Mở bài (Sapo)</option>
          {doc.draft.sections.map((s, i) => (
            <option key={i} value={`Mục ${i + 1} (index=${i}): ${s.heading}`}>
              Mục {i + 1}: {s.heading}
            </option>
          ))}
          <option value="Câu hỏi thường gặp (FAQ)">Câu hỏi thường gặp (FAQ)</option>
        </select>
        {messages.length > 0 && (
          <button
            type="button"
            className="shrink-0 rounded-md border border-line px-2 py-1 text-[11px] text-muted hover:bg-slate-100 hover:text-text"
            disabled={busy}
            onClick={() => {
              setMessages([]);
              setError(null);
            }}
          >
            Xóa
          </button>
        )}
      </div>

      {/* Chat Messages */}
      <div ref={scrollRef} className="flex flex-1 flex-col gap-3 overflow-y-auto px-3 py-3">
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col gap-2.5 rounded-xl border border-line bg-raised/40 p-3.5 text-xs text-muted">
            <p className="text-sm font-medium text-text">
              Vừa đọc bài bên trái, vừa nhắn AI góp ý hoặc sửa trực tiếp tại đây:
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Hỏi đánh giá SEO, giọng văn, lỗi câu dài (AI chỉ trả lời, không tự sửa bài).</li>
              <li>Yêu cầu sửa đúng Mở bài, Mục bất kỳ, Title/H1/Meta hoặc FAQ — giữ nguyên các phần khác.</li>
            </ul>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="chip cursor-pointer text-left text-xs"
                  disabled={busy || disabled}
                  onClick={() => void send(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const changeGroups = msg.proposal && msg.asked ? diffDraftGroups(msg.asked, msg.proposal) : [];
            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${msg.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    msg.role === "user"
                      ? "whitespace-pre-wrap bg-accent text-white"
                      : "border border-line bg-raised/60 text-text"
                  }`}
                >
                  {msg.role === "user" ? msg.content : <ChatReplyText content={msg.content} />}
                </div>

                {msg.proposal && msg.asked && (
                  <div className="w-full rounded-xl border border-line bg-surface p-3 text-xs shadow-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-text">
                        Đề xuất sửa ({changeGroups.length > 0 ? `${changeGroups.length} phần thay đổi` : "cập nhật bài"})
                      </span>
                      {msg.status === "applied" && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                          ✓ Đã áp dụng
                        </span>
                      )}
                      {msg.status === "dismissed" && <span className="text-muted">Đã bỏ qua</span>}
                    </div>

                    {changeGroups.length > 0 && (
                      <div className="mt-2 flex flex-col gap-1.5">
                        {changeGroups.map((grp) => (
                          <details
                            key={grp.key}
                            open={changeGroups.length === 1}
                            className="rounded-lg border border-line/80 bg-raised/40 px-2.5 py-1.5"
                          >
                            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 font-medium text-text [&::-webkit-details-marker]:hidden">
                              <span className="truncate">{grp.title}</span>
                              <span className="shrink-0 text-[11px] text-accent">
                                {grp.items.length} thay đổi ▾
                              </span>
                            </summary>
                            <div className="mt-2 flex flex-col gap-2 border-t border-line/70 pt-2">
                              {grp.items.map((c) => (
                                <div key={c.field}>
                                  <p className="mb-0.5 text-[11px] font-semibold text-muted">{c.field}</p>
                                  {c.before && (
                                    <p className="max-h-36 overflow-y-auto whitespace-pre-wrap text-rose-700/90 line-through">
                                      {c.before}
                                    </p>
                                  )}
                                  <p className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap font-medium text-emerald-700">
                                    {c.after}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </details>
                        ))}
                      </div>
                    )}

                    {msg.status === "pending" && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                        <button type="button" className={`${primary} !px-3 !py-1.5 !text-xs`} onClick={() => applyProposal(msg.id)}>
                          Áp dụng vào bài viết
                        </button>
                        <button type="button" className={`${button} !px-2.5 !py-1.5 !text-xs`} onClick={() => dismissProposal(msg.id)}>
                          Bỏ qua
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}

        {busy && (
          <div className="flex items-center gap-2 self-start rounded-2xl border border-line bg-raised/60 px-3 py-2 text-xs text-muted">
            <span className="spinner" aria-hidden="true" />
            <span>{mine ? "Claude của bạn" : "AI"} đang đọc bài viết và phản hồi…</span>
          </div>
        )}
      </div>

      {/* Footer Input */}
      <footer className="flex flex-col gap-1.5 border-t border-line bg-surface p-3">
        {error && <Problem message={error} />}
        <ModelPicker mine kind="writing" compact disabled={busy || disabled} />
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            maxLength={1500}
            aria-label="Nhắn cho trợ lý AI bài viết"
            className={`${field} min-w-0 flex-1 resize-none !py-1.5 text-sm`}
            placeholder="Nhắn yêu cầu sửa Mở bài, Mục N, lỗi câu dài, Title/Meta… (Enter gửi)"
            value={text}
            disabled={busy || disabled}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
          />
          <button
            type="button"
            className={`${primary} shrink-0 !px-3.5 !py-2`}
            disabled={busy || disabled || !text.trim()}
            onClick={() => void send()}
          >
            {busy ? "…" : "Gửi"}
          </button>
        </div>
      </footer>
    </div>
  );
}

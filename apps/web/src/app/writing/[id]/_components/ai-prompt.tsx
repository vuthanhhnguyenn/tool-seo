"use client"; // Conversational AI drawer for Q&A and editing the full outline (titles, H1, meta, slug, sections, FAQ)

import { OutlineChatResponseSchema, OutlineProposalSchema, type OutlineDoc, type OutlineProposal } from "@seo/shared";
import { useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { button, field, primary, Problem } from "../../../_components/ui";
import { readStoredAiModel } from "../../_components/model-picker";
import { outlineText, sectionText, updateSection } from "../_utils/outline-ops";
import { DiffView } from "./diff-view";

const QUICK = [
  "Đánh giá dàn ý này đã ổn chưa?",
  "Viết lại Title SEO, H1 và Meta hấp dẫn hơn",
  "Gộp gọn lại còn 5 mục H2",
  "Thêm câu hỏi FAQ sát nhu cầu khách",
];

type ChatMsg = {
  id: string;
  role: "user" | "assistant";
  content: string;
  proposal?: OutlineDoc | null;
  asked?: OutlineDoc;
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

function diffOutlineGroups(before: OutlineDoc, after: OutlineDoc): ChangeGroup[] {
  const b = before.outline;
  const a = after.outline;
  const groups: ChangeGroup[] = [];

  const metaItems: ChangeItem[] = [];
  a.titles.forEach((t, i) => {
    const prev = b.titles[i] ?? "";
    if (t.trim() !== prev.trim()) metaItems.push({ field: `Title SEO ${i + 1}`, before: prev, after: t });
  });
  if ((a.h1 ?? "").trim() !== (b.h1 ?? "").trim()) {
    metaItems.push({ field: "Tiêu đề H1", before: b.h1 ?? "", after: a.h1 ?? "" });
  }
  if (a.meta.trim() !== b.meta.trim()) {
    metaItems.push({ field: "Meta description", before: b.meta, after: a.meta });
  }
  if (a.slug.trim() !== b.slug.trim()) {
    metaItems.push({ field: "Slug", before: b.slug, after: a.slug });
  }
  if (metaItems.length > 0) {
    groups.push({ key: "meta", title: "Title SEO, H1, Meta & Slug", items: metaItems });
  }

  const maxSec = Math.max(b.sections.length, a.sections.length);
  for (let i = 0; i < maxSec; i++) {
    const bs = b.sections[i];
    const as = a.sections[i];
    if (!bs && as) {
      groups.push({
        key: `sec-${i}`,
        title: `Thêm Mục ${i + 1}: ${as.heading}`,
        items: [{ field: "Nội dung mới", before: "", after: `H${as.level}: ${as.heading}${as.angle ? ` — ${as.angle}` : ""}` }],
      });
      continue;
    }
    if (bs && !as) {
      groups.push({
        key: `sec-${i}`,
        title: `Xóa Mục ${i + 1}: ${bs.heading}`,
        items: [{ field: "Mục bị xóa", before: `H${bs.level}: ${bs.heading}`, after: "(Đã xóa)" }],
      });
      continue;
    }
    if (!bs || !as) continue;

    const secItems: ChangeItem[] = [];
    const bHead = `H${bs.level}: ${bs.heading}${bs.angle ? ` — ${bs.angle}` : ""}`;
    const aHead = `H${as.level}: ${as.heading}${as.angle ? ` — ${as.angle}` : ""}`;
    if (bHead !== aHead) {
      secItems.push({ field: "Tiêu đề / Góc nhìn", before: bHead, after: aHead });
    }
    if (bs.mustCover.join(" | ") !== as.mustCover.join(" | ")) {
      secItems.push({
        field: "Ý phải nói",
        before: bs.mustCover.map((x) => `• ${x}`).join("\n") || "(Trống)",
        after: as.mustCover.map((x) => `• ${x}`).join("\n") || "(Trống)",
      });
    }
    const bTerms = [...bs.secondary, ...bs.terms].join(", ");
    const aTerms = [...as.secondary, ...as.terms].join(", ");
    if (bTerms !== aTerms) {
      secItems.push({ field: "Từ khóa / Cụm nên có", before: bTerms || "(Trống)", after: aTerms || "(Trống)" });
    }
    if (bs.targetWords !== as.targetWords) {
      secItems.push({ field: "Độ dài", before: `${bs.targetWords} từ`, after: `${as.targetWords} từ` });
    }
    if (secItems.length > 0) {
      groups.push({ key: `sec-${i}`, title: `Mục ${i + 1}: ${as.heading}`, items: secItems });
    }
  }

  if (b.faq.join("\n") !== a.faq.join("\n")) {
    groups.push({
      key: "faq",
      title: "Câu hỏi thường gặp (FAQ)",
      items: [
        {
          field: "Danh sách câu hỏi",
          before: b.faq.length ? b.faq.map((q) => `• ${q}`).join("\n") : "(Trống)",
          after: a.faq.length ? a.faq.map((q) => `• ${q}`).join("\n") : "(Trống)",
        },
      ],
    });
  }

  return groups;
}

type Props = {
  articleId: number;
  doc: OutlineDoc;
  target: number | null;
  /** Absent: the box sits inside one section, so it stays a compact single-section rewriter. */
  setTarget?: (target: number | null) => void;
  before: () => Promise<boolean>;
  accept: (proposal: OutlineDoc) => void;
};

export function AiPrompt({ articleId, doc, target, setTarget, before, accept }: Props) {
  if (!setTarget) {
    return <SectionAiPrompt articleId={articleId} doc={doc} target={target} before={before} accept={accept} />;
  }
  return (
    <OutlineChatPanel
      articleId={articleId}
      doc={doc}
      target={target}
      setTarget={setTarget}
      before={before}
      accept={accept}
    />
  );
}

function OutlineChatPanel({
  articleId,
  doc,
  target,
  setTarget,
  before,
  accept,
}: Props & { setTarget: (target: number | null) => void }) {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const nextIdRef = useRef(0);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, busy]);

  async function send(customText?: string) {
    const content = (customText ?? text).trim();
    if (!content || busy) return;
    setBusy(true);
    setError(null);
    setText("");

    const userMsg: ChatMsg = { id: `u-${++nextIdRef.current}`, role: "user", content };
    const history = messages.slice(-10).map((m) => ({ role: m.role, content: m.content }));
    const snapshot = doc;
    setMessages((prev) => [...prev, userMsg]);

    try {
      if (!(await before())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
      const got = await callBe(
        OutlineChatResponseSchema,
        `writing/articles/${articleId}/outline/chat`,
        jsonBody("POST", { message: content, history, sectionIndex: target, aiModel: readStoredAiModel() }),
      );
      const aiMsg: ChatMsg = {
        id: `a-${++nextIdRef.current}`,
        role: "assistant",
        content: got.reply,
        proposal: got.proposal,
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
    if (msg.asked !== doc && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Áp dụng đề xuất sẽ ghi đè các sửa đó. Tiếp tục?")) {
      return;
    }
    accept(msg.proposal);
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, status: "applied" } : m)),
    );
  }

  function dismissProposal(msgId: string) {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, status: "dismissed" } : m)),
    );
  }

  return (
    <div className="flex h-[calc(100dvh-10.5rem)] min-h-[460px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-xs">
      {/* Scope & Clear Bar */}
      <div className="flex items-center gap-2 border-b border-line bg-raised/40 px-3.5 py-2 text-xs">
        <span className="shrink-0 font-medium text-muted">Phạm vi:</span>
        <select
          className={`${field} min-w-0 flex-1 !py-1 !text-xs`}
          value={target ?? ""}
          onChange={(e) => setTarget(e.target.value === "" ? null : Number(e.target.value))}
        >
          <option value="">Toàn bộ dàn ý (Title, H1, Meta, Slug, H2/H3, FAQ)</option>
          {doc.outline.sections.map((s, i) => (
            <option key={i} value={i}>
              Tập trung Mục {i + 1}: {s.heading}
            </option>
          ))}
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
      <div
        ref={scrollRef}
        className="flex flex-1 flex-col gap-3 overflow-y-auto px-3.5 py-3.5"
      >
        {messages.length === 0 ? (
          <div className="my-auto flex flex-col gap-2.5 rounded-xl border border-line bg-raised/40 p-3.5 text-xs text-muted">
            <p className="text-sm font-medium text-text">
              Vừa xem dàn ý bên trái, vừa chat sửa trực tiếp tại đây:
            </p>
            <ul className="list-disc space-y-1 pl-4">
              <li>Hỏi góp ý, đánh giá (AI chỉ trả lời, không tự sửa bài).</li>
              <li>Nhắn sửa đồng bộ Title SEO, H1, Meta, Slug, H2/H3, FAQ.</li>
              <li>Xem rõ từng phần đổi rồi mới bấm <strong>Áp dụng</strong>.</li>
            </ul>
            <div className="flex flex-wrap gap-1.5 pt-1">
              {QUICK.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="chip cursor-pointer text-left text-xs"
                  disabled={busy}
                  onClick={() => void send(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const changeGroups = msg.proposal && msg.asked ? diffOutlineGroups(msg.asked, msg.proposal) : [];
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
                        Đề xuất sửa ({changeGroups.length > 0 ? `${changeGroups.length} mục thay đổi` : "cập nhật dàn ý"})
                      </span>
                      {msg.status === "applied" && (
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
                          ✓ Đã áp dụng
                        </span>
                      )}
                      {msg.status === "dismissed" && (
                        <span className="text-muted">Đã bỏ qua</span>
                      )}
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
                                    <p className="whitespace-pre-wrap text-rose-700/90 line-through">
                                      {c.before}
                                    </p>
                                  )}
                                  <p className="mt-0.5 whitespace-pre-wrap font-medium text-emerald-700">
                                    {c.after}
                                  </p>
                                </div>
                              ))}
                            </div>
                          </details>
                        ))}
                      </div>
                    )}

                    <details className="mt-2">
                      <summary className="cursor-pointer text-[11px] font-medium text-muted hover:text-text">
                        Xem toàn bộ Diff chi tiết
                      </summary>
                      <div className="mt-1.5 max-h-56 overflow-y-auto rounded-lg border border-line p-2">
                        <DiffView before={outlineText(msg.asked)} after={outlineText(msg.proposal)} />
                      </div>
                    </details>

                    {msg.status === "pending" && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-line pt-2">
                        <button type="button" className={`${primary} !px-3 !py-1.5 !text-xs`} onClick={() => applyProposal(msg.id)}>
                          Áp dụng vào dàn ý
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
            <span>AI đang đọc dàn ý và phản hồi…</span>
          </div>
        )}
      </div>

      {/* Footer Input */}
      <footer className="flex flex-col gap-1.5 border-t border-line bg-surface p-3">
        {error && <Problem message={error} />}
        <div className="flex items-end gap-2">
          <textarea
            rows={2}
            maxLength={1500}
            aria-label="Nhắn cho trợ lý AI dàn ý"
            className={`${field} min-w-0 flex-1 resize-none !py-1.5 text-sm`}
            placeholder="Nhắn yêu cầu sửa Title, H1, Meta, H2/H3, FAQ… (Enter gửi)"
            value={text}
            disabled={busy}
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
            disabled={busy || !text.trim()}
            onClick={() => void send()}
          >
            {busy ? "…" : "Gửi"}
          </button>
        </div>
      </footer>
    </div>
  );
}

function SectionAiPrompt({ articleId, doc, target, before, accept }: Omit<Props, "setTarget">) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<(OutlineProposal & { asked: OutlineDoc; target: number | null }) | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    setAnswer(null);
    try {
      if (!(await before())) throw new Error("Chưa lưu được dàn ý, hãy thử lại");
      const got = await callBe(OutlineProposalSchema, `writing/articles/${articleId}/outline/ai-edit`, jsonBody("POST", { instruction: text, sectionIndex: target }));
      setAnswer({ ...got, asked: doc, target });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  function take() {
    if (!answer) return;
    const at = answer.target;
    const changed = at === null ? answer.asked !== doc : answer.asked.outline.sections[at] !== doc.outline.sections[at];
    if (changed && !window.confirm("Bạn đã sửa dàn ý sau khi hỏi AI. Nhận đề xuất sẽ mất các sửa đó. Tiếp tục?")) return;
    accept(at === null ? answer.proposal : updateSection(doc, at, answer.proposal.outline.sections[at]));
    setAnswer(null);
    setText("");
  }

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <h2 className="text-sm font-semibold">AI viết lại mục này</h2>
      <textarea
        rows={2}
        maxLength={1000}
        aria-label="Yêu cầu viết lại mục"
        className={field}
        placeholder="Ví dụ: viết kỹ hơn về cách chọn số lớp carton"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <button type="button" className={`${primary} self-start`} disabled={busy || !text.trim()} onClick={() => void send()}>
        {busy && <span className="spinner" aria-hidden="true" />}
        {busy ? "AI đang sửa…" : "Gửi yêu cầu"}
      </button>
      {error && <Problem message={error} />}
      {answer && (
        <div className="flex flex-col gap-2">
          <p className="text-xs font-medium">Đề xuất của AI (chưa lưu)</p>
          <DiffView
            before={answer.target === null ? outlineText(answer.asked) : sectionText(answer.asked.outline.sections[answer.target])}
            after={answer.target === null ? outlineText(answer.proposal) : sectionText(answer.proposal.outline.sections[answer.target])}
          />
          <div className="flex gap-2">
            <button type="button" className={primary} onClick={take}>
              Nhận
            </button>
            <button type="button" className={button} onClick={() => setAnswer(null)}>
              Bỏ
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

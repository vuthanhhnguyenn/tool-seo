"use client"; // The assistant beside an outline or a draft: questions, and changes the writer accepts one by one

import { useEffect, useRef, useState } from "react";
import { CLAUDE_MAX_IMAGES } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { AddImages, ImageRow, ImageTray } from "../../../my-assistant/_components/chat-images";
import { CopyButton } from "../../../my-assistant/_components/copy-button";
import { Icon } from "../../../my-assistant/_components/icon";
import { MarkdownView } from "../../../my-assistant/_components/markdown-view";
import { IMAGE_ONLY, imageData, pastedImages, useChatImages, type ChatImage } from "../../../my-assistant/_utils/chat-images";
import { button, primary, Problem } from "../../../_components/ui";
import { ModelPicker, useMyClaude } from "../../_components/model-picker";
import { loadChat, saveChat } from "../_utils/chat-store";

export type ChangeGroup = { key: string; title: string; items: { field: string; before: string; after: string }[] };
export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ChatProposal = {
  changes: ChangeGroup[];
  /** Puts the change into the text; false when the writer backed out. */
  apply: () => boolean;
};
type Message = ChatTurn & { id: number; images?: ChatImage[]; proposal?: ChatProposal; status?: "pending" | "applied" | "dismissed" };

type Props = {
  /** One conversation for each text, kept while the tab is open. */
  storeKey: string;
  /** "bài viết" or "dàn ý" */
  subject: string;
  quick: string[];
  placeholder: string;
  scope: { value: string; options: { value: string; label: string }[]; onChange: (value: string) => void };
  disabled?: boolean;
  ask: (message: string, history: ChatTurn[], signal: AbortSignal, images: string[]) => Promise<{ reply: string; proposal?: ChatProposal }>;
};

function Waiting({ who, subject }: { who: string; subject: string }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <p className="flex items-center gap-2.5 text-sm text-muted">
      <span aria-hidden="true" className="size-2 rounded-full bg-accent motion-safe:animate-pulse" />
      <span role="status">{who} đang đọc {subject}</span>
      {seconds > 2 && <span className="tabular-nums" aria-hidden="true">{seconds} giây</span>}
    </p>
  );
}

function Proposal({ message, subject, onApply, onDismiss }: { message: Message; subject: string; onApply: () => void; onDismiss: () => void }) {
  const groups = message.proposal?.changes ?? [];
  if (!message.proposal) return null;
  return (
    <section aria-label="Đề xuất sửa" className="rounded-2xl border border-line p-3 text-sm">
      <p className="flex items-center justify-between gap-2 font-semibold">
        {groups.length > 0 ? `Đề xuất sửa ${groups.length} phần` : `Đề xuất cập nhật ${subject}`}
        {message.status === "applied" && <span className="flex items-center gap-1 font-medium text-accent"><Icon name="check" size={15} />Đã áp dụng</span>}
        {message.status === "dismissed" && <span className="font-medium text-muted">Đã bỏ qua</span>}
      </p>
      <div className="mt-1 divide-y divide-line">
        {groups.map((group) => (
          <details key={group.key} open={groups.length === 1 && message.status === "pending"} className="group/change py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 truncate">{group.title}</span>
              <span className="text-muted transition-transform group-open/change:rotate-180"><Icon name="down" size={15} /></span>
            </summary>
            <div className="mt-2 flex flex-col gap-3">
              {group.items.map((item) => (
                <div key={item.field} className="flex flex-col gap-1.5">
                  {group.items.length > 1 && <p className="text-xs font-medium text-muted">{item.field}</p>}
                  {item.before && <p className="max-h-40 overflow-y-auto whitespace-pre-wrap text-muted line-through decoration-danger/50">{item.before}</p>}
                  <p className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-xl bg-accent/8 px-3 py-2">{item.after}</p>
                </div>
              ))}
            </div>
          </details>
        ))}
      </div>
      {message.status === "pending" && (
        <div className="mt-2 flex gap-2">
          <button type="button" className={primary} onClick={onApply}>Áp dụng vào {subject}</button>
          <button type="button" className={button} onClick={onDismiss}>Bỏ qua</button>
        </div>
      )}
    </section>
  );
}

export function ChatPanel({ storeKey, subject, quick, placeholder, scope, disabled, ask }: Props) {
  const [messages, setMessages] = useState<Message[]>(() => loadChat(storeKey).map((turn, id) => ({ ...turn, id })));
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mine = useMyClaude();
  const chat = useChatImages();
  const log = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const sentAt = useRef(0);

  useEffect(() => saveChat(storeKey, messages.map(({ role, content }) => ({ role, content }))), [storeKey, messages]);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => { if (busy) sentAt.current = Date.now(); }, [busy]);
  useEffect(() => {
    // A long answer is read from its start, so the question goes to the top instead of the end into view.
    const el = log.current;
    const question = el?.querySelector<HTMLElement>("[data-last-question]");
    if (el && question) el.scrollTop = question.offsetTop - 12;
  }, [messages.length, busy]);
  useEffect(() => {
    const area = box.current;
    // Nothing to measure while the other tab is showing.
    if (!area?.scrollHeight) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 160)}px`;
  }, [text]);

  async function send(raw: string) {
    // Only the owner's Claude can see pictures.
    const images = mine ? chat.images : [];
    const content = raw.trim() || (images.length > 0 ? IMAGE_ONLY : "");
    if (!content || busy || disabled || chat.reading) return;
    // Each question starts from nothing, so pictures sent a moment ago go along again.
    const seen = mine ? [...messages.slice(-10).flatMap((m) => m.images ?? []), ...images].slice(-CLAUDE_MAX_IMAGES) : [];
    const history = messages.slice(-10).map(({ role, content: said }) => ({ role, content: said }));
    const control = new AbortController();
    request.current = control;
    setBusy(true);
    setError(null);
    setText("");
    if (images.length > 0) chat.reset();
    setMessages((all) => [...all, { id: all.length, role: "user", content, images }]);
    try {
      const got = await ask(content, history, control.signal, imageData(seen));
      if (control.signal.aborted) return;
      setMessages((all) => [...all, { id: all.length, role: "assistant", content: got.reply, proposal: got.proposal, status: got.proposal && "pending" }]);
    } catch (cause) {
      if (control.signal.aborted) return;
      setError(errorMessage(cause));
      // The question goes back into the box so it can be sent again.
      setMessages((all) => all.slice(0, -1));
      setText((now) => now || content);
      if (images.length > 0) chat.reset(images);
    } finally {
      if (request.current === control) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  function stop() {
    // Stop appears where Send was: the second tap of a double tap must not cancel the question.
    if (Date.now() - sentAt.current < 600) return;
    request.current?.abort();
    request.current = null;
    setBusy(false);
    const question = messages.at(-1);
    if (question?.role !== "user") return;
    setMessages((all) => all.slice(0, -1));
    setText((now) => now || question.content);
    if (question.images?.length) chat.reset(question.images);
  }

  const mark = (id: number, status: Message["status"]) => setMessages((all) => all.map((m) => (m.id === id ? { ...m, status } : m)));
  const lastQuestion = messages.findLastIndex((m) => m.role === "user");

  return (
    <div className="chat-panel flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-line bg-surface">
      <div ref={log} role="log" aria-label={`Trò chuyện về ${subject}`} className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-width:thin]">
        {messages.length === 0 && !busy && (
          <div className="my-auto flex flex-col gap-3">
            <p className="text-center font-semibold">Bạn muốn sửa gì trong {subject}?</p>
            <ul className="flex flex-col divide-y divide-line">
              {quick.map((q) => (
                <li key={q}>
                  <button type="button" disabled={disabled} onClick={() => void send(q)} className="w-full py-2.5 text-left text-sm text-muted transition-colors hover:text-accent">{q}</button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {messages.map((message, i) =>
          message.role === "user" ? (
            <div key={message.id} data-last-question={i === lastQuestion ? "" : undefined} className="flex flex-col gap-2">
              {message.images && message.images.length > 0 && <ImageRow urls={message.images.map((image) => image.url)} />}
              <p className="ml-auto w-fit max-w-[88%] whitespace-pre-wrap rounded-[18px] bg-raised px-3.5 py-2 text-[15px] [overflow-wrap:anywhere]">{message.content}</p>
            </div>
          ) : (
            <div key={message.id} className="flex min-w-0 flex-col gap-2 [&_.markdown]:text-[15px] [&_.markdown]:leading-[1.6]">
              <Proposal
                message={message}
                subject={subject}
                onApply={() => message.proposal?.apply() && mark(message.id, "applied")}
                onDismiss={() => mark(message.id, "dismissed")}
              />
              <MarkdownView text={message.content} />
              <div className="-ml-2"><CopyButton compact label="Chép câu trả lời" text={message.content} /></div>
            </div>
          ),
        )}
        {busy && <Waiting who={mine ? "Claude của bạn" : "AI"} subject={subject} />}
      </div>

      <form
        className="flex flex-col gap-2 p-3 pt-0"
        onSubmit={(event) => {
          event.preventDefault();
          void send(text);
        }}
        onPaste={(event) => {
          const files = pastedImages(event.clipboardData);
          if (files.length === 0) return;
          event.preventDefault();
          if (mine) void chat.add(files);
          else setError("Chỉ Claude của bạn đọc được ảnh. Chọn Claude ở ô AI rồi dán lại.");
        }}
        onDragOver={(event) => mine && event.dataTransfer.types.includes("Files") && event.preventDefault()}
        onDrop={(event) => {
          if (!mine || !event.dataTransfer.types.includes("Files")) return;
          event.preventDefault();
          void chat.add([...event.dataTransfer.files]);
        }}
      >
        {error && <Problem message={error} />}
        <div className="flex flex-col gap-1 rounded-[20px] border border-line p-2 transition-colors focus-within:border-accent">
          {mine && <ImageTray chat={chat} />}
          <textarea
            ref={box}
            rows={1}
            maxLength={1500}
            aria-label={`Nhắn cho trợ lý AI ${subject}`}
            className="max-h-40 min-h-9 w-full resize-none !bg-transparent px-2 py-1.5 text-[15px] leading-normal outline-none placeholder:text-muted pointer-coarse:text-[16px]"
            placeholder={placeholder}
            value={text}
            disabled={disabled}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
              event.preventDefault();
              void send(text);
            }}
          />
          <div className="flex min-w-0 items-center gap-1">
            {mine && <AddImages chat={chat} disabled={disabled} className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-text pointer-coarse:size-11" />}
            <select
              aria-label="Phần cần sửa"
              title="Phần cần sửa"
              className="h-8 min-w-20 flex-1 cursor-pointer truncate rounded-full !bg-transparent px-2 text-xs text-muted hover:bg-raised pointer-coarse:h-11"
              value={scope.value}
              disabled={disabled}
              onChange={(event) => scope.onChange(event.target.value)}
            >
              {scope.options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <ModelPicker kind="writing" compact quiet disabled={busy || disabled} />
            {/* Keys: one reused button would turn into "submit" during the click on Stop and send again. */}
            {busy ? (
              <button key="stop" type="button" aria-label="Dừng" title="Dừng" onClick={stop} className="grid size-9 shrink-0 place-items-center rounded-full bg-raised pointer-coarse:size-11">
                <span aria-hidden="true" className="size-3 rounded-[3px] bg-text" />
              </button>
            ) : (
              <button key="send" type="submit" aria-label="Gửi" title="Gửi" disabled={disabled || chat.reading || (!text.trim() && !(mine && chat.images.length > 0))} className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition-opacity disabled:opacity-35 pointer-coarse:size-11">
                <Icon name="send" size={18} />
              </button>
            )}
          </div>
        </div>
        {messages.length > 0 && !busy && (
          <button type="button" className="self-center text-xs text-muted hover:text-text pointer-coarse:min-h-9" onClick={() => { setMessages([]); setError(null); box.current?.focus(); }}>
            Cuộc trò chuyện mới
          </button>
        )}
      </form>
    </div>
  );
}

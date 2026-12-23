"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useStream } from "@/lib/use-stream";
import { button, field, primary, Spinner } from "../ui";
import { assistantEvent } from "./assistant-stream";
import { AssistantMarkdown } from "./markdown";
import { BUTTON_SIZE, clampPosition, snapPosition, type Point, type Viewport } from "./position";

const STORAGE_KEY = "writing-assistant-position";
const LIMIT = 500;
const SUGGESTIONS = [
  "Màng PE khác màng bóng khí chỗ nào?",
  "Title chuẩn SEO dài bao nhiêu ký tự?",
  "Rank Math cần điền gì?",
];
const ARROWS: Record<string, Point> = {
  ArrowLeft: { x: -16, y: 0 }, ArrowRight: { x: 16, y: 0 },
  ArrowUp: { x: 0, y: -16 }, ArrowDown: { x: 0, y: 16 },
};

type Message = {
  role: "user" | "assistant";
  text: string;
  sources?: { title: string; url: string }[];
  usedWeb?: boolean;
  error?: string;
  stopped?: boolean;
};

function viewport(): Viewport {
  return { width: window.innerWidth, height: window.innerHeight };
}

function loadPosition(): Point {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (Number.isFinite(value?.x) && Number.isFinite(value?.y)) return value;
  } catch {
    // Storage can be disabled.
  }
  return { x: 100_000, y: 100_000 };
}

export function Assistant() {
  const page = usePathname();
  // My assistant has its own composer in the same corner.
  return page === "/login" || page.startsWith("/login/") || page === "/my-assistant" ? null : <AssistantWidget page={page} />;
}

function AssistantWidget({ page }: { page: string }) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<Point | null>(null);
  const [size, setSize] = useState<Viewport>({ width: 0, height: 0 });
  const [dragging, setDragging] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const launcher = useRef<HTMLButtonElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const savedPosition = useRef<Point | null>(null);
  const drag = useRef<{ id: number; start: Point; origin: Point; moved: boolean } | null>(null);
  const ignoreClick = useRef(false);
  const request = useRef<symbol | null>(null);
  const { run, busy, abort } = useStream();

  useEffect(() => {
    savedPosition.current = loadPosition();
    const resize = () => {
      const next = viewport();
      setSize(next);
      if (savedPosition.current) setPosition(clampPosition(savedPosition.current, next));
    };
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);

  useEffect(() => () => { request.current = null; abort(); }, [abort]);
  useEffect(() => {
    function shortcuts(event: globalThis.KeyboardEvent) {
      if (event.ctrlKey && event.key === "/") {
        event.preventDefault();
        setOpen(true);
        composer.current?.focus();
      } else if (event.key === "Escape" && open && !event.defaultPrevented) {
        event.preventDefault();
        setOpen(false);
        launcher.current?.focus();
      }
    }
    window.addEventListener("keydown", shortcuts);
    return () => window.removeEventListener("keydown", shortcuts);
  }, [open]);
  useEffect(() => { if (open) composer.current?.focus(); }, [open]);
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight; }, [messages, busy, open]);

  function savePosition(next: Point) {
    savedPosition.current = next;
    setPosition(clampPosition(next, viewport()));
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* Storage can be disabled. */ }
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || !position) return;
    ignoreClick.current = false;
    drag.current = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, origin: position, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    const x = event.clientX - current.start.x;
    const y = event.clientY - current.start.y;
    if (!current.moved && Math.hypot(x, y) < 5) return;
    current.moved = true;
    setDragging(true);
    setPosition(clampPosition({ x: current.origin.x + x, y: current.origin.y + y }, viewport()));
  }

  function pointerEnd(event: PointerEvent<HTMLButtonElement>) {
    const current = drag.current;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (event.type !== "pointerup") {
      setPosition(clampPosition(current.origin, viewport()));
      return;
    }
    const x = event.clientX - current.start.x;
    const y = event.clientY - current.start.y;
    ignoreClick.current = current.moved || Math.hypot(x, y) >= 5;
    if (!ignoreClick.current) return;
    const windowSize = viewport();
    const snapped = snapPosition({ x: current.origin.x + x, y: current.origin.y + y }, windowSize);
    savePosition({ ...snapped, x: snapped.x + BUTTON_SIZE / 2 < windowSize.width / 2 ? 0 : 100_000 });
  }

  function moveWithKeys(event: KeyboardEvent<HTMLButtonElement>) {
    const offset = ARROWS[event.key];
    if (!offset || !position) return;
    event.preventDefault();
    savePosition(clampPosition({ x: position.x + offset.x, y: position.y + offset.y }, viewport()));
  }

  function updateReply(update: (message: Message) => Message) {
    setMessages((current) => [...current.slice(0, -1), update(current[current.length - 1])]);
  }

  async function ask(raw: string, previous = messages) {
    const question = raw.trim();
    if (!question || question.length > LIMIT || request.current) return;
    const id = Symbol();
    request.current = id;
    setInput("");
    setMessages([...previous, { role: "user", text: question }, { role: "assistant", text: "" }]);
    const history = previous.filter((message) => message.text && !message.error && !message.stopped).slice(-6)
      .map(({ role, text }) => ({ role, text: text.slice(0, 1500) }));
    let terminal = false;
    await run("writing/assistant/ask", { question, page: page.slice(0, 100), history }, (name, data) => {
      if (request.current !== id || terminal) return;
      const event = assistantEvent(name, data);
      if (!event) return;
      if (event.name === "delta") {
        updateReply((message) => ({ ...message, text: message.text + event.text }));
        return;
      }
      terminal = true;
      if (event.name === "done") {
        updateReply((message) => ({ ...message, sources: event.sources, usedWeb: event.usedWeb }));
      } else {
        updateReply((message) => ({ ...message, error: event.message }));
      }
    });
    if (request.current !== id) return;
    request.current = null;
    if (!terminal) updateReply((message) => ({ ...message, error: "Kết nối bị ngắt. Hãy thử lại." }));
  }

  function stop() {
    request.current = null;
    abort();
    updateReply((message) => ({ ...message, stopped: true }));
  }

  function close() {
    setOpen(false);
    launcher.current?.focus();
  }

  // An article has its own assistant beside the text; a second one would cover its buttons.
  if (/^\/writing\/\d+/.test(page)) return null;

  const onRight = !position || position.x + BUTTON_SIZE / 2 >= size.width / 2;
  const narrow = size.width < 520;
  const panelWidth = Math.min(380, size.width - 24);
  const adjacentInset = onRight ? size.width - (position?.x ?? size.width) + 12 : (position?.x ?? 0) + BUTTON_SIZE + 12;
  const inset = narrow ? 12 : Math.max(12, Math.min(adjacentInset, size.width - panelWidth - 12));
  const buttonY = position?.y ?? 12;
  const panelBelow = narrow && buttonY + BUTTON_SIZE / 2 < size.height / 2;

  return (
    <>
      <button
        ref={launcher}
        type="button"
        className="assistant-launcher"
        data-dragging={dragging || undefined}
        style={position ? { left: position.x, top: position.y, right: "auto", bottom: "auto" } : undefined}
        aria-label="Trợ lý"
        title="Trợ lý"
        aria-keyshortcuts="Control+/"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerEnd}
        onPointerCancel={pointerEnd}
        onLostPointerCapture={pointerEnd}
        onKeyDown={moveWithKeys}
        onClick={(event) => {
          if (event.detail && ignoreClick.current) return;
          if (open) close();
          else setOpen(true);
        }}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
          <path d="m10 2 2.4 6.6L19 11l-6.6 2.4L10 20l-2.4-6.6L1 11l6.6-2.4L10 2Z" />
          <path d="M20 14v7m-3.5-3.5h7" />
        </svg>
      </button>
      {open && (
        <section
          role="dialog"
          aria-label="Trợ lý tra cứu"
          className="assistant-dialog"
          style={{
            ...(onRight ? { right: inset } : { left: inset }),
            ...(narrow ? {
              [panelBelow ? "top" : "bottom"]: panelBelow ? buttonY + BUTTON_SIZE + 8 : size.height - buttonY + 8,
              maxHeight: Math.max(0, (panelBelow ? size.height - buttonY - BUTTON_SIZE : buttonY) - 20),
            } : {
              top: `clamp(12px, ${buttonY}px, calc(100dvh - var(--assistant-height) - 12px))`,
            }),
            transformOrigin: `${onRight ? "right" : "left"} ${panelBelow ? "top" : "bottom"}`,
          }}
        >
          <header className="flex flex-wrap items-center gap-2 border-b p-3">
            <h2 className="mr-auto font-semibold">Trợ lý tra cứu</h2>
            <button type="button" className={button} onClick={() => {
              request.current = null;
              abort();
              setMessages([]);
              setInput("");
              composer.current?.focus();
            }}>Cuộc mới</button>
            <button type="button" className={button} aria-label="Đóng trợ lý" onClick={close}>×</button>
          </header>
          <div ref={log} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3" role="log" aria-label="Tin nhắn" aria-live="polite">
            {!messages.length && SUGGESTIONS.map((question) => (
              <button key={question} type="button" className={`${button} block h-auto text-left`} onClick={() => void ask(question)}>{question}</button>
            ))}
            {messages.map((message, index) => (
              <div key={index} className={`assistant-message rounded-xl p-3 ${message.role === "user" ? "ml-8 bg-blue-100" : "mr-4 bg-raised"}`}>
                {message.role === "user" ? <p className="whitespace-pre-wrap">{message.text}</p> : <AssistantMarkdown text={message.text} />}
                {busy && index === messages.length - 1 && !message.text && !message.error && !message.stopped && !message.sources && <p><Spinner /> Đang tra cứu…</p>}
                {(message.usedWeb || Boolean(message.sources?.length)) && (
                  <div className="mt-2 border-t pt-2 text-xs">
                    {message.usedWeb && <span className="badge badge-blue">Có tra web</span>}
                    {Boolean(message.sources?.length) && <p className="font-semibold">Nguồn</p>}
                    {message.sources?.map((source, sourceIndex) => <a key={sourceIndex} className="link block" href={source.url} target="_blank" rel="noreferrer">{source.title}</a>)}
                  </div>
                )}
                {message.stopped && <p className="text-xs text-muted">Đã dừng</p>}
                {message.error && (
                  <div role="alert" className="mt-2 rounded-lg bg-red-50 p-2 text-red-800">
                    <p>{message.error}</p>
                    {index === messages.length - 1 && <button type="button" className={button} disabled={busy} onClick={() => void ask(messages[index - 1].text, messages.slice(0, index - 1))}>Thử lại</button>}
                  </div>
                )}
              </div>
            ))}
          </div>
          <form className="grid gap-2 border-t p-3" onSubmit={(event) => { event.preventDefault(); void ask(input); }}>
            <textarea ref={composer} aria-label="Câu hỏi" className={field} rows={2} maxLength={LIMIT} value={input} placeholder="Bạn muốn tra cứu gì?" onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void ask(input);
              }
            }} />
            <div className="flex items-center justify-end gap-2">
              {input.length >= 450 && <span className="mr-auto text-xs text-muted">{input.length}/{LIMIT}</span>}
              {busy && !messages.at(-1)?.stopped ? <button type="button" className={button} onClick={stop}>Dừng</button> : <button type="submit" className={primary} disabled={!input.trim()}>Gửi</button>}
            </div>
          </form>
        </section>
      )}
    </>
  );
}

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { DEFAULT_CLAUDE_MODEL, type ClaudeMode, type ClaudeModel, type ClaudeSend, type ClaudeSource, type ClaudeSourceItem, type ClaudeSourceTopic } from "@seo/shared";
import { IMAGE_ONLY, imageData, pastedImages, useChatImages } from "../_utils/chat-images";
import { AddImages, ImageTray } from "./chat-images";
import { Icon } from "./icon";
import { SourcePicker } from "./source-picker";

export const MODES: { id: ClaudeMode; label: string }[] = [
  { id: "ask", label: "Hỏi" },
  { id: "analyze", label: "Phân tích" },
  { id: "write", label: "Viết bài" },
];
const MODELS: { id: ClaudeModel; label: string }[] = [
  { id: "opus", label: "Opus 5.5, kỹ nhất" },
  { id: "sonnet", label: "Sonnet, nhẹ hơn" },
  { id: "haiku", label: "Haiku, nhanh nhất" },
];
const PLACEHOLDER = {
  ask: "Hỏi về từ khóa, nội dung, Rank Math…",
  analyze: "Dán đường dẫn trang hoặc nội dung bài cần phân tích",
};
const input = "w-full rounded-xl bg-raised px-3.5 py-2.5 text-[16px] placeholder:text-muted";

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label className={`flex flex-col gap-1 text-sm text-muted [&>*]:text-text ${wide ? "sm:col-span-2" : ""}`}>
      {label}
      {children}
    </label>
  );
}

export function Composer({ mode, onMode, draft, onDraft, sources, source, onSource, topics, busy, sending, onSend, onStop }: {
  mode: ClaudeMode;
  onMode: (mode: ClaudeMode) => void;
  draft: string;
  onDraft: (text: string) => void;
  sources: ClaudeSourceItem[];
  source: ClaudeSource | null;
  onSource: (source: ClaudeSource | null) => void;
  /** The articles the chosen run suggests; null while they load. */
  topics: ClaudeSourceTopic[] | null;
  /** An answer is being written in this conversation. */
  busy: boolean;
  sending: boolean;
  /** Resolves true when the question was accepted, so the form can be emptied. */
  onSend: (body: ClaudeSend) => Promise<boolean>;
  onStop: () => void;
}) {
  const [model, setModel] = useState<ClaudeModel>(DEFAULT_CLAUDE_MODEL);
  const [web, setWeb] = useState(true);
  const [brief, setBrief] = useState({ keyword: "", secondary: "", pageType: "blog" as "blog" | "product", words: 1200, facts: "", notes: "" });
  const box = useRef<HTMLTextAreaElement>(null);
  const chat = useChatImages();
  const [dropping, setDropping] = useState(false);
  const busySince = useRef(0);
  const writing = mode === "write";
  const picked = mode === "ask" ? null : source;
  const filled = writing ? brief.keyword.trim() !== "" : draft.trim() !== "" || picked !== null || chat.images.length > 0;
  const ready = filled && !busy && !sending && !chat.reading;

  useEffect(() => {
    const area = box.current;
    if (!area) return;
    area.style.height = "auto";
    area.style.height = `${Math.min(area.scrollHeight, 220)}px`;
  }, [draft, mode]);

  const addImages = useRef(chat.add);
  useEffect(() => {
    addImages.current = chat.add;
  });
  useEffect(() => {
    // Anywhere on the page: there is only one box a picture can go to.
    function paste(event: ClipboardEvent) {
      const files = pastedImages(event.clipboardData);
      if (files.length === 0) return;
      event.preventDefault();
      void addImages.current(files);
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  useEffect(() => {
    if (busy) busySince.current = Date.now();
  }, [busy]);

  /** Stop appears where Send was, so the second tap of a double tap must not cancel the question. */
  function stop() {
    if (Date.now() - busySince.current > 600) onStop();
  }

  async function submit() {
    if (!ready) return;
    const images = imageData(chat.images);
    const sent = await onSend(
      writing
        ? {
            mode, model, web, images, ...(picked && { source: picked }),
            brief: { ...brief, secondary: brief.secondary.split(/[,\n]/).map((k) => k.trim()).filter(Boolean) },
          }
        : { mode, model, web, images, text: draft.trim() || images.length === 0 ? draft : IMAGE_ONLY, ...(picked && { source: picked }) },
    );
    if (!sent) return;
    chat.reset();
    if (writing) {
      setBrief((b) => ({ ...b, keyword: "", secondary: "", notes: "" }));
      onMode("ask");
    } else onDraft("");
  }

  const hint = mode === "write" ? undefined : picked ? "Bạn muốn Claude chú ý điều gì? Có thể để trống" : PLACEHOLDER[mode];
  const set = <K extends keyof typeof brief>(key: K, value: (typeof brief)[K]) => setBrief((b) => ({ ...b, [key]: value }));

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setDropping(false)}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDropping(false);
        void chat.add([...event.dataTransfer.files]);
      }}
      className={`rounded-3xl border bg-surface p-2.5 transition-shadow focus-within:shadow-(--glow) ${dropping ? "border-accent" : "border-line"}`}
    >
      <div role="radiogroup" aria-label="Việc cần làm" className="relative mb-2 grid w-full grid-cols-3 rounded-full bg-raised p-1 sm:w-80">
        <span
          aria-hidden="true"
          className="absolute inset-y-1 left-1 w-[calc((100%-0.5rem)/3)] rounded-full bg-surface transition-transform duration-300 ease-(--ease)"
          style={{ transform: `translateX(${MODES.findIndex((m) => m.id === mode) * 100}%)` }}
        />
        {MODES.map((m) => (
          <label key={m.id} className={`relative cursor-pointer rounded-full py-1.5 pointer-coarse:py-2.5 text-center text-sm transition-colors has-focus-visible:outline-2 has-focus-visible:outline-accent ${mode === m.id ? "font-semibold text-text" : "text-muted hover:text-text"}`}>
            <input type="radio" name="mode" className="sr-only" checked={mode === m.id} onChange={() => onMode(m.id)} />
            {m.label}
          </label>
        ))}
      </div>

      {mode === "analyze" && (sources.length > 0 || source) && (
        <div className="px-1.5 pb-1.5">
          <Field label="Dữ liệu trong tool">
            <SourcePicker className={input} items={sources} value={source} onChange={onSource} />
          </Field>
        </div>
      )}
      {writing ? (
        <div className="grid max-h-[45dvh] gap-3 overflow-y-auto p-1.5 sm:grid-cols-2">
          {(sources.length > 0 || source) && (
            <Field label="Dựa trên kết quả nghiên cứu" wide={!source}>
              <SourcePicker className={input} items={sources} value={source} onChange={onSource} />
            </Field>
          )}
          {source && (
            <Field label="Chủ đề trong lượt này">
              <select
                className={input}
                disabled={!topics?.length}
                value={topics?.findIndex((t) => t.keyword === brief.keyword) ?? -1}
                onChange={(event) => {
                  const topic = topics?.[Number(event.target.value)];
                  if (topic) setBrief((b) => ({ ...b, keyword: topic.keyword, secondary: topic.secondary.slice(0, 30).join(", ") }));
                }}
              >
                <option value={-1} disabled>{!topics ? "Đang tải" : topics.length ? "Chọn để điền từ khóa" : "Lượt này chưa có chủ đề"}</option>
                {topics?.map((topic, i) => <option key={i} value={i}>{topic.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Từ khóa chính" wide>
            <input className={input} value={brief.keyword} maxLength={200} onChange={(e) => set("keyword", e.target.value)} placeholder="Ví dụ: màng PE quấn pallet" required />
          </Field>
          <Field label="Loại trang">
            <select className={input} value={brief.pageType} onChange={(e) => set("pageType", e.target.value as "blog" | "product")}>
              <option value="blog">Bài blog</option>
              <option value="product">Trang sản phẩm</option>
            </select>
          </Field>
          <Field label="Độ dài">
            <select className={input} value={brief.words} onChange={(e) => set("words", Number(e.target.value))}>
              {[800, 1200, 1600, 2000, 2500].map((n) => <option key={n} value={n}>{`Khoảng ${n.toLocaleString("vi-VN")} từ`}</option>)}
            </select>
          </Field>
          <details className="group sm:col-span-2">
            <summary className="flex min-h-9 pointer-coarse:min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium text-accent">
              <span className="transition-transform group-open:rotate-45"><Icon name="plus" size={15} /></span>
              Từ khóa phụ, thông tin Hupuna, yêu cầu khác
            </summary>
            <div className="grid gap-3 pt-2">
              <Field label="Từ khóa phụ, cách nhau bằng dấu phẩy">
                <input className={input} value={brief.secondary} onChange={(e) => set("secondary", e.target.value)} />
              </Field>
              <Field label="Thông tin của Hupuna: giá, giao hàng, bảo hành. Không ghi thì bài để chỗ trống cho bạn bổ sung">
                <textarea className={input} rows={2} maxLength={4000} value={brief.facts} onChange={(e) => set("facts", e.target.value)} />
              </Field>
              <Field label="Yêu cầu khác">
                <textarea className={input} rows={2} maxLength={4000} value={brief.notes} onChange={(e) => set("notes", e.target.value)} />
              </Field>
            </div>
          </details>
        </div>
      ) : (
        <textarea
          ref={box}
          rows={1}
          maxLength={60_000}
          value={draft}
          onChange={(event) => onDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter also ends a Vietnamese input method composition; that one must not send.
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void submit();
          }}
          aria-label={hint}
          placeholder={hint}
          className="block max-h-55 w-full resize-none bg-transparent! px-3 py-2 text-[16px] leading-relaxed outline-none placeholder:text-muted"
        />
      )}

      <ImageTray chat={chat} />
      <div className="flex items-center gap-1.5 pt-1.5">
        <AddImages chat={chat} className="grid size-9 pointer-coarse:size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-text" />
        <button
          type="button"
          aria-pressed={web}
          onClick={() => setWeb(!web)}
          title="Cho phép tìm trên web và đọc trang công khai"
          className={`inline-flex min-h-9 pointer-coarse:min-h-11 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-full px-3 text-sm transition-colors ${web ? "bg-accent/10 font-medium text-accent" : "text-muted hover:bg-raised"}`}
        >
          <Icon name="globe" size={16} />
          Tra web
        </button>
        <select
          aria-label="Model"
          value={model}
          onChange={(e) => setModel(e.target.value as ClaudeModel)}
          className="min-h-9 pointer-coarse:min-h-11 min-w-0 cursor-pointer rounded-full bg-transparent! px-2.5 text-sm text-muted hover:bg-raised"
        >
          {MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select>
        {busy ? (
          <button type="button" onClick={stop} aria-label="Dừng trả lời" title="Dừng trả lời" className="ml-auto grid size-10 shrink-0 pointer-coarse:size-11 place-items-center rounded-full bg-text text-surface transition-transform active:scale-95">
            <span aria-hidden="true" className="size-3.5 rounded-[3px] bg-current" />
          </button>
        ) : (
          <button type="submit" disabled={!ready} aria-label={writing ? "Viết bài" : "Gửi"} className="ml-auto grid size-10 shrink-0 pointer-coarse:size-11 place-items-center rounded-full bg-accent text-on-accent transition-[transform,opacity] active:scale-95 disabled:opacity-35">
            <Icon name="send" size={19} />
          </button>
        )}
      </div>
    </form>
  );
}

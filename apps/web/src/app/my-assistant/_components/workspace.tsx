"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  ClaudeSourceItemSchema,
  ClaudeSourceTopicSchema,
  ClaudeThreadSummarySchema,
  DEFAULT_CLAUDE_MODEL,
  type ClaudeAsk,
  type ClaudeMessage,
  type ClaudeMode,
  type ClaudeSend,
  type ClaudeSource,
  type ClaudeSourceItem,
  type ClaudeSourceTopic,
  type ClaudeThreadSummary,
} from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { confirmProduct } from "@/lib/confirm-product";
import { anything } from "@/lib/use-load";
import type { OwnerCall } from "../_utils/owner-call";
import { useConversation } from "../_utils/use-conversation";
import { agreeText, allowText, DECLINE_TEXT } from "./ask-card";
import { Composer } from "./composer";
import { Icon, type IconName } from "./icon";
import { LiveView, MessageView } from "./message-view";
import type { SettingsTab } from "./settings";
import { readSource, sourceKey } from "./source-picker";

const ThreadListSchema = z.array(ClaudeThreadSummarySchema);
const SourcesSchema = z.array(ClaudeSourceItemSchema);
const TopicsSchema = z.array(ClaudeSourceTopicSchema);
const SavedSchema = z.object({ articleId: z.number() });
const SentSchema = z.object({ threadId: z.string() });
const STARTERS: { mode: ClaudeMode; icon: IconName; title: string; hint: string; draft: string }[] = [
  { mode: "ask", icon: "ask", title: "Hỏi", hint: "Trong tool đang có bao nhiêu lượt nghiên cứu, bài viết?", draft: "Trong tool đang có bao nhiêu lượt nghiên cứu và bài viết? Bài nào đang dở?" },
  { mode: "analyze", icon: "analyze", title: "Phân tích", hint: "Đọc kết quả từ khóa, đối thủ trong tool, hoặc một đường dẫn", draft: "" },
  { mode: "write", icon: "write", title: "Viết bài", hint: "Từ kết quả nghiên cứu ra bài hoàn chỉnh, lưu vào Bài viết", draft: "" },
];
const day = new Intl.DateTimeFormat("vi-VN", { day: "numeric", month: "numeric", hour: "2-digit", minute: "2-digit" });
const iconButton = "grid size-9 pointer-coarse:size-11 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-raised hover:text-text";

function fixRequest(message: ClaudeMessage): string {
  const list = (message.findings ?? []).map((f) => `- ${f.message}${f.quote ? ` (đoạn: "${f.quote}")` : ""}`);
  return `Sửa bài trên theo các mục dưới đây, giữ nguyên phần còn lại. Trả lại toàn bộ bài theo đúng khuôn cũ, gồm cả title, meta và slug.\n\n${list.join("\n")}`;
}

export function Workspace({ password, call, onSettings, onLock }: { password: string; call: OwnerCall; onSettings: (tab: SettingsTab) => void; onLock: () => void }) {
  const [threads, setThreads] = useState<ClaudeThreadSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [listOpen, setListOpen] = useState(false);
  // The research pages link here with the run to read.
  const [source, setSource] = useState<ClaudeSource | null>(() => readSource(new URLSearchParams(window.location.search).get("source")));
  const [mode, setMode] = useState<ClaudeMode>(source ? "analyze" : "ask");
  const [sources, setSources] = useState<ClaudeSourceItem[]>([]);
  const [topics, setTopics] = useState<{ key: string; items: ClaudeSourceTopic[] } | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    try {
      setThreads(await call(ThreadListSchema, "threads"));
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
  }, [call]);
  useEffect(() => {
    async function first() {
      await loadList();
    }
    void first();
  }, [loadList]);

  useEffect(() => {
    // Without the list the assistant still answers, so a failure only hides the choice.
    call(SourcesSchema, "sources").then(setSources, () => setSources([]));
  }, [call]);
  const key = source && sourceKey(source);
  useEffect(() => {
    if (!key) return;
    let current = true;
    call(TopicsSchema, `sources/${key.replace(":", "/")}/topics`).then(
      (items) => current && setTopics({ key, items }),
      (cause) => {
        if (!current) return;
        setTopics({ key, items: [] });
        setProblem(errorMessage(cause));
      },
    );
    return () => {
      current = false;
    };
  }, [call, key]);

  const { thread, live, error, refresh } = useConversation(selected, password, call, loadList);
  const busy = live !== null;

  // Follow the text while the reader is at the bottom; leave them alone once they scroll up.
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const area = scroller.current;
    if (area && following.current) area.scrollTop = area.scrollHeight;
  }, [thread]);
  useEffect(() => {
    // The text flows in between two updates of the page, so its height is what counts.
    const area = scroller.current;
    if (!area?.firstElementChild) return;
    const grown = new ResizeObserver(() => {
      if (following.current) area.scrollTop = area.scrollHeight;
    });
    grown.observe(area.firstElementChild);
    return () => grown.disconnect();
  }, []);

  function open(id: string | null) {
    following.current = true;
    setProblem(null);
    setSelected(id);
    setListOpen(false);
    if (id === null) setMode("ask");
  }

  async function act(work: () => Promise<void>): Promise<boolean> {
    setSending(true);
    setProblem(null);
    try {
      await work();
      return true;
    } catch (cause) {
      setProblem(errorMessage(cause));
      return false;
    } finally {
      setSending(false);
    }
  }

  const send = (body: ClaudeSend) =>
    act(async () => {
      if (body.mode === "write" && body.brief && !(await confirmProduct(body.brief.keyword, body.brief.secondary ?? [])))
        throw new Error("Chưa viết. Xác nhận sản phẩm rồi gửi lại.");
      const { threadId } = await call(SentSchema, "messages", "POST", { ...body, ...(selected && { threadId: selected }) });
      following.current = true;
      setSelected(threadId);
      refresh();
      void loadList();
    });
  const retry = () =>
    act(async () => {
      await call(SentSchema, `threads/${selected}/retry`, "POST");
      following.current = true;
      refresh();
    });
  const say = (text: string) => send({ mode: "ask", web: false, model: DEFAULT_CLAUDE_MODEL, text });
  const allow = (asks: ClaudeAsk[]) =>
    act(async () => {
      await call(anything, "permissions", "PUT", { grants: Object.fromEntries(asks.map((a) => [a.id, true])) });
    }).then((saved) => saved && say(allowText(asks)));
  const save = (message: ClaudeMessage) =>
    act(async () => {
      await call(SavedSchema, `threads/${selected}/messages/${message.id}/article`, "POST");
      refresh();
    });
  const remove = (id: string) =>
    act(async () => {
      await call(anything, `threads/${id}`, "DELETE");
      setRemoving(null);
      if (selected === id) open(null);
      await loadList();
    });

  const messages = thread?.messages ?? [];
  const unanswered = !busy && messages.at(-1)?.role === "user";

  return (
    <main className="relative flex h-[calc(100dvh-3.5rem)] w-full min-w-0 flex-none overflow-hidden lg:h-dvh">
      {listOpen && <button type="button" aria-label="Đóng danh sách" className="absolute inset-0 z-10 bg-navy/30 xl:hidden" onClick={() => setListOpen(false)} />}
      <aside
        id="threads"
        aria-label="Các cuộc trò chuyện"
        className={`absolute inset-y-0 left-0 z-20 flex w-72 flex-col border-r border-line bg-surface transition-[translate,visibility] duration-300 ease-(--ease) xl:visible xl:static xl:translate-x-0 ${listOpen ? "visible translate-x-0" : "invisible -translate-x-full"}`}
      >
        <div className="p-3">
          <button type="button" onClick={() => open(null)} className="flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 font-medium text-accent transition-colors hover:bg-raised">
            <Icon name="plus" />
            Cuộc trò chuyện mới
          </button>
        </div>
        <ul className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3 pb-3">
          {threads?.length === 0 && <li className="px-3 py-2 text-sm text-muted">Chưa có cuộc trò chuyện nào.</li>}
          {threads?.map((t) => (
            <li key={t.id} className={`group/row flex items-center rounded-xl transition-colors ${t.id === selected ? "bg-accent/10" : "hover:bg-raised"}`}>
              {removing === t.id ? (
                <div className="flex w-full items-center gap-2 px-3 py-2 text-sm">
                  <span className="flex-1">Xóa hẳn?</span>
                  <button type="button" className="min-h-8 pointer-coarse:min-h-11 px-2 text-muted" onClick={() => setRemoving(null)}>Giữ lại</button>
                  <button type="button" className="min-h-8 pointer-coarse:min-h-11 px-2 font-medium text-danger" onClick={() => remove(t.id)}>Xóa</button>
                </div>
              ) : (
                <>
                  <button type="button" aria-current={t.id === selected ? "true" : undefined} onClick={() => open(t.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
                    <span className="block truncate text-[15px]">{t.title}</span>
                    <span className="block text-[13px] text-muted">{t.running ? "Đang trả lời" : day.format(new Date(t.updatedAt))}</span>
                  </button>
                  <button type="button" aria-label={`Xóa ${t.title}`} onClick={() => setRemoving(t.id)} className="mr-1 grid size-8 pointer-coarse:size-11 place-items-center rounded-full text-muted transition-opacity hover:text-danger focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100">
                    <Icon name="trash" size={16} />
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
      </aside>

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-14 items-center gap-1 px-3 sm:px-4">
          <button type="button" className={`${iconButton} xl:hidden`} aria-label="Các cuộc trò chuyện" aria-expanded={listOpen} aria-controls="threads" onClick={() => setListOpen(true)}><Icon name="menu" /></button>
          <h1 className="min-w-0 flex-1 truncate px-1.5 text-base">{thread?.title ?? "Trợ lý riêng"}</h1>
          <button type="button" className={iconButton} aria-label="Quyền của Claude" title="Quyền của Claude" onClick={() => onSettings("quyen")}><Icon name="shield" /></button>
          <button type="button" className={iconButton} aria-label="Skill của Claude" title="Skill của Claude" onClick={() => onSettings("skill")}><Icon name="book" /></button>
          <button type="button" className={iconButton} aria-label="Cài đặt trợ lý" title="Cài đặt trợ lý" onClick={() => onSettings("ket-noi")}><Icon name="settings" /></button>
          <button type="button" className={iconButton} aria-label="Khóa trang" title="Khóa trang" onClick={onLock}><Icon name="lock" /></button>
        </header>

        <div
          ref={scroller}
          onScroll={(event) => {
            const area = event.currentTarget;
            following.current = area.scrollHeight - area.scrollTop - area.clientHeight < 80;
          }}
          className="flex-1 overflow-y-auto overscroll-contain"
        >
          <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-7 px-4 pb-8 pt-4">
            {selected === null ? (
              <div className="my-auto flex flex-col gap-7">
                <h2 className="text-center text-[28px] leading-tight text-balance">Hôm nay bạn cần gì?</h2>
                <div className="grid gap-3 sm:grid-cols-3">
                  {STARTERS.map((s) => (
                    <button
                      key={s.mode}
                      type="button"
                      onClick={() => {
                        setMode(s.mode);
                        setDraft(s.draft);
                      }}
                      className={`flex gap-3 rounded-2xl border bg-surface p-4 text-left transition-colors hover:border-accent sm:flex-col ${mode === s.mode ? "border-accent" : "border-line"}`}
                    >
                      <span className="text-accent"><Icon name={s.icon} size={22} /></span>
                      <span>
                        <span className="block font-semibold">{s.title}</span>
                        <span className="block text-sm text-muted">{s.hint}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              !thread && !error && <div className="flex flex-col gap-3" role="status" aria-label="Đang tải"><div className="skeleton ml-auto h-10 w-1/2" /><div className="skeleton h-24" /></div>
            )}
            {messages.map((message, i) => (
              <MessageView
                key={message.id}
                message={message}
                password={password}
                last={!busy && i === messages.length - 1}
                onRetry={retry}
                onSave={save}
                saving={sending}
                onRead={({ type, id }) => send({ mode: "analyze", model: DEFAULT_CLAUDE_MODEL, source: { type, id } })}
                answers={{ onAgree: (asks) => say(agreeText(asks)), onDecline: () => say(DECLINE_TEXT), onAllow: allow }}
                onFix={(m) => send({ mode: "ask", web: false, model: DEFAULT_CLAUDE_MODEL, text: fixRequest(m) })}
              />
            ))}
            {live && <LiveView answer={live} />}
            {unanswered && (
              <p className="flex flex-wrap items-center gap-3 text-muted">
                Câu này chưa có trả lời.
                <button type="button" className="btn rounded-full" onClick={retry}>Gửi lại</button>
              </p>
            )}
          </div>
        </div>

        <div className="mx-auto w-full max-w-3xl px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4">
          {(problem ?? error) && <p role="alert" className="mb-2 rounded-xl bg-danger/10 px-4 py-2.5 text-[15px] text-danger">{problem ?? error}</p>}
          <Composer
            mode={mode}
            onMode={setMode}
            draft={draft}
            onDraft={setDraft}
            sources={sources}
            source={source}
            onSource={setSource}
            topics={topics?.key === key ? topics.items : null}
            busy={busy}
            sending={sending}
            onSend={send}
            onStop={() => act(async () => void (await call(anything, `threads/${selected}/stop`, "POST")))}
          />
        </div>
      </section>
    </main>
  );
}

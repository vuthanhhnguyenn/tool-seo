"use client"; // the owner's Claude writes a whole article from the form "Viết bài mới"

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { ClaudeModelSchema, type ArticleCreate, type ClaudeModel, type ClaudeSend } from "@seo/shared";
import { BeHttpError, errorMessage } from "@/lib/be-client";
import { anything } from "@/lib/use-load";
import { button, Card, Problem, Spinner } from "../../_components/ui";
import { PasswordForm } from "../../my-assistant/_components/lock-screen";
import { LiveView, MessageView } from "../../my-assistant/_components/message-view";
import { ownerCall, savedPassword } from "../../my-assistant/_utils/owner-call";
import { useConversation } from "../../my-assistant/_utils/use-conversation";

export type ClaudeJob = { threadId: string } | { article: ArticleCreate; model: ClaudeModel };

const SentSchema = z.object({ threadId: z.string() });
const SavedSchema = z.object({ articleId: z.number() });
const KEY = "seo.writing.claude";

export const savedClaudeModel = {
  get(): ClaudeModel | null {
    try {
      return ClaudeModelSchema.safeParse(sessionStorage.getItem(KEY)).data ?? null;
    } catch {
      return null;
    }
  },
  set(model: ClaudeModel | null) {
    try {
      if (model) sessionStorage.setItem(KEY, model);
      else sessionStorage.removeItem(KEY);
    } catch {
      /* chosen again next time */
    }
  },
};

export function toRequest(article: ArticleCreate, model: ClaudeModel): ClaudeSend {
  return {
    mode: "write",
    model,
    save: true,
    brief: {
      keyword: article.focusKeyword,
      secondary: article.secondaryKeywords.map((k) => k.trim()).filter(Boolean),
      pageType: article.pageType === "product" ? "product" : "blog",
      words: article.style.targetWords,
      facts: article.facts,
      notes: article.notes,
      intents: article.intents ?? [article.intent],
      questions: article.questions,
      groupId: article.groupId || null,
      style: article.style,
      sourceUrl: article.pageType === "rewrite" ? article.sourceUrl : null,
    },
    ...(article.competitorRunId && { source: { type: "competitors" as const, id: article.competitorRunId } }),
  };
}

function Writing({ job, password, onBack, onLocked }: { job: ClaudeJob; password: string; onBack: () => void; onLocked: () => void }) {
  const router = useRouter();
  const call = useMemo(() => ownerCall(password), [password]);
  const [threadId, setThreadId] = useState("threadId" in job ? job.threadId : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const sent = useRef(false);
  const settled = useCallback(() => undefined, []);
  const { thread, live, error, refresh } = useConversation(threadId, password, call, settled);
  const answer = thread?.messages.findLast((m) => m.role === "assistant");
  const articleId = live ? undefined : answer?.articleId;

  const act = useCallback(
    async (work: () => Promise<void>) => {
      setProblem(null);
      try {
        await work();
      } catch (cause) {
        if (cause instanceof BeHttpError && cause.status === 403) {
          savedPassword.set("");
          onLocked();
        } else setProblem(errorMessage(cause));
      }
    },
    [onLocked],
  );

  useEffect(() => {
    // Once: React runs effects twice in development.
    if (sent.current || threadId || !("article" in job)) return;
    sent.current = true;
    void act(async () => {
      const { threadId: id } = await call(SentSchema, "messages", "POST", toRequest(job.article, job.model));
      setThreadId(id);
      window.history.replaceState(null, "", `/writing/new?claude=${id}`);
    });
  }, [act, call, job, threadId]);

  useEffect(() => {
    if (articleId) router.replace(`/writing/${articleId}`);
  }, [articleId, router]);

  const shown = problem ?? error;
  return (
    <Card title={thread?.title ?? "Claude đang viết bài"}>
      {shown && <Problem message={shown} />}
      {!shown && !live && !answer && <Spinner label="Đang gửi yêu cầu cho Claude" />}
      {live && <LiveView answer={live} />}
      {!live && answer && !articleId && (
        <MessageView
          message={answer}
          last
          saving={saving}
          onRetry={() => act(async () => {
            await call(SentSchema, `threads/${threadId}/retry`, "POST");
            refresh();
          })}
          onSave={(message) => act(async () => {
            setSaving(true);
            try {
              const saved = await call(SavedSchema, `threads/${threadId}/messages/${message.id}/article`, "POST");
              router.replace(`/writing/${saved.articleId}`);
            } finally {
              setSaving(false);
            }
          })}
        />
      )}
      {articleId && <Spinner label="Đang mở bài viết" />}
      <div className="flex flex-wrap items-center gap-3 border-t border-line pt-4 text-sm">
        {live ? (
          <>
            <button type="button" className={button} onClick={() => act(async () => void (await call(anything, `threads/${threadId}/stop`, "POST")))}>Dừng</button>
            <span className="text-muted">Bạn có thể rời trang. Viết xong, bài tự nằm trong mục Bài viết.</span>
          </>
        ) : (
          <>
            <button type="button" className={button} onClick={onBack}>Về biểu mẫu</button>
            {shown && <Link href="/my-assistant" className="text-accent hover:underline">Mở Trợ lý riêng</Link>}
          </>
        )}
      </div>
    </Card>
  );
}

export function ClaudeWriting({ job, onBack }: { job: ClaudeJob; onBack: () => void }) {
  const [password, setPassword] = useState(() => savedPassword.get());
  const locked = useCallback(() => setPassword(""), []);
  if (password) return <Writing job={job} password={password} onBack={onBack} onLocked={locked} />;
  return (
    <Card title="Mở Claude của bạn">
      <p className="text-sm text-muted">Claude chạy bằng gói thuê bao riêng của bạn. Nhập mật khẩu trang Trợ lý riêng, một lần cho tới khi đóng tab.</p>
      <div className="max-w-sm">
        <PasswordForm
          label="Mở và viết bài"
          onOpen={(typed) => {
            savedPassword.set(typed);
            setPassword(typed);
          }}
        />
      </div>
      <button type="button" className={`${button} self-start`} onClick={onBack}>Về biểu mẫu</button>
    </Card>
  );
}

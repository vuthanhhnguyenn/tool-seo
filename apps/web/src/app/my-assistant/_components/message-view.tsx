"use client";

import { memo, useDeferredValue, useMemo } from "react";
import { parseWrittenArticle, type ClaudeMessage, type ClaudeRunRef } from "@seo/shared";
import { useSmoothText } from "@/lib/use-smooth-text";
import type { LiveAnswer } from "../_utils/live-answer";
import { AskCard, type AskAnswers } from "./ask-card";
import { startedRuns } from "../_utils/steps";
import { ArticleView } from "./article-view";
import { SentImages } from "./chat-images";
import { CopyButton } from "./copy-button";
import { MarkdownView } from "./markdown-view";
import { RunCard } from "./run-card";
import { DoneSteps, LiveSteps, Now } from "./step-trail";

const LONG = 600;

const Question = memo(function Question({ text }: { text: string }) {
  const style = "ml-auto w-fit max-w-[85%] rounded-[20px] bg-accent px-4 py-2.5 text-on-accent [overflow-wrap:anywhere]";
  if (text.length <= LONG) return <p className={`${style} whitespace-pre-wrap`}>{text}</p>;
  return (
    <details className={style}>
      <summary className="cursor-pointer list-none">
        {text.slice(0, 200)}… <span className="underline underline-offset-2">Xem đủ</span>
      </summary>
      <p className="mt-2 whitespace-pre-wrap">{text.slice(200)}</p>
    </details>
  );
});

export const MessageView = memo(function MessageView({ message, last, onRetry, onFix, onSave, saving, onRead, answers, password }: {
  message: ClaudeMessage;
  last: boolean;
  onRetry: () => void;
  onFix?: (message: ClaudeMessage) => void;
  onSave: (message: ClaudeMessage) => void;
  saving: boolean;
  /** Asks Claude to read a run it started, once that is finished. */
  onRead?: (run: ClaudeRunRef) => void;
  /** Where the owner can reply; without it Claude's requests are not shown. */
  answers?: AskAnswers;
  /** Opens the pictures sent with a question. */
  password: string;
}) {
  const article = useMemo(() => (message.role === "assistant" ? parseWrittenArticle(message.text) : null), [message]);
  if (message.role === "user")
    return (
      <div className="flex flex-col gap-2">
        {message.images && <SentImages ids={message.images} password={password} />}
        <Question text={message.text} />
      </div>
    );
  return (
    <div className="group/answer flex flex-col gap-3">
      {message.steps && <DoneSteps steps={message.steps} ms={message.ms} />}
      {article ? (
        <ArticleView
          article={article}
          findings={message.findings} onFix={last && onFix ? () => onFix(message) : undefined}
          // An article cut off by an error or a stop is not worth saving.
          save={message.error || message.stopped ? undefined : { articleId: message.articleId, busy: saving, run: () => onSave(message) }}
        />
      ) : (
        message.text && <MarkdownView text={message.text} />
      )}
      {startedRuns(message.steps ?? []).map((run) => (
        <RunCard key={`${run.type}${run.id}`} run={run} onRead={last && onRead ? () => onRead(run) : undefined} />
      ))}
      {last && answers && message.asks && <AskCard asks={message.asks} busy={saving} {...answers} />}
      {message.stopped && <p className="text-sm text-muted">Bạn đã dừng câu trả lời này.</p>}
      {message.error && <p role="alert" className="rounded-xl bg-danger/10 px-4 py-3 text-[15px] text-danger">{message.error}</p>}
      <div className="-ml-2 flex items-center gap-1">
        {message.text && !article && <CopyButton compact label="Chép câu trả lời" text={message.text} />}
        {last && (message.error || message.stopped) && (
          <button type="button" className="btn ml-2 rounded-full" onClick={onRetry}>Gửi lại</button>
        )}
      </div>
    </div>
  );
});

export function LiveView({ answer }: { answer: LiveAnswer }) {
  // Typing and scrolling stay smooth while a long text is laid out again.
  const text = useDeferredValue(useSmoothText(answer.text));
  const article = useMemo(() => parseWrittenArticle(text), [text]);
  const opening = !article && /^\s*---/.test(text);
  const current = answer.steps.findLast((s) => s.running);
  const label = current?.title
    ?? answer.activity
    ?? (article ? `Đang viết, đã được ${text.split(/\s+/).length.toLocaleString("vi-VN")} từ` : opening ? "Đang viết tiêu đề và mở bài" : "Đang viết câu trả lời");
  return (
    <div className="answer-live flex flex-col gap-4">
      <LiveSteps steps={answer.steps.filter((s) => s !== current)} />
      {article ? <ArticleView article={article} writing /> : !opening && text && <MarkdownView text={text} />}
      {startedRuns(answer.steps).map((run) => <RunCard key={`${run.type}${run.id}`} run={run} />)}
      <Now label={label} detail={current?.detail} ms={answer.ms} />
    </div>
  );
}

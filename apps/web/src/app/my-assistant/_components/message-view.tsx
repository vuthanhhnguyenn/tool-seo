"use client";

import { memo, useDeferredValue, useMemo } from "react";
import { parseWrittenArticle, type ClaudeMessage, type ClaudeStep } from "@seo/shared";
import type { LiveAnswer } from "../_utils/live-answer";
import { AskCard, type AskAnswers } from "./ask-card";
import { ArticleView } from "./article-view";
import { CopyButton } from "./copy-button";
import { Icon } from "./icon";
import { MarkdownView } from "./markdown-view";

const LONG = 600;

function Activity({ label }: { label: string }) {
  return (
    <p role="status" className="flex items-center gap-2.5 text-[15px] text-muted">
      <span aria-hidden="true" className="size-2 rounded-full bg-accent motion-safe:animate-pulse" />
      {label}
    </p>
  );
}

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

/** What Claude really did in the tool, as the tool recorded it. */
function Steps({ steps }: { steps: ClaudeStep[] }) {
  const failed = steps.filter((s) => !s.ok).length;
  return (
    <details className="group/steps text-sm text-muted">
      <summary className="flex min-h-8 pointer-coarse:min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 hover:text-text">
        <Icon name="check" size={15} />
        Đã dùng {steps.length} chức năng của tool{failed > 0 && `, ${failed} không làm được`}
        <span className="transition-transform group-open/steps:rotate-180"><Icon name="down" size={14} /></span>
      </summary>
      <ol className="mt-1 flex flex-col gap-1.5 border-l border-line pl-4">
        {steps.map((step, i) => (
          <li key={i} className={step.ok ? undefined : "text-danger"}>
            {step.title}{step.detail && `: ${step.detail}`}
          </li>
        ))}
      </ol>
    </details>
  );
}

export const MessageView = memo(function MessageView({ message, last, onRetry, onFix, onSave, saving, answers }: {
  message: ClaudeMessage;
  last: boolean;
  onRetry: () => void;
  onFix?: (message: ClaudeMessage) => void;
  onSave: (message: ClaudeMessage) => void;
  saving: boolean;
  /** Where the owner can reply; without it Claude's requests are not shown. */
  answers?: AskAnswers;
}) {
  const article = useMemo(() => (message.role === "assistant" ? parseWrittenArticle(message.text) : null), [message]);
  if (message.role === "user") return <Question text={message.text} />;
  return (
    <div className="group/answer flex flex-col gap-3">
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
      {message.steps && <Steps steps={message.steps} />}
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
  const text = useDeferredValue(answer.text);
  const article = useMemo(() => parseWrittenArticle(text), [text]);
  const opening = !article && /^\s*---/.test(text);
  return (
    <div className="flex flex-col gap-4">
      {article ? <ArticleView article={article} writing /> : !opening && text && <MarkdownView text={text} />}
      {(answer.activity || opening || article) && (
        <Activity label={answer.activity ?? (article ? `Đang viết, đã được ${text.split(/\s+/).length.toLocaleString("vi-VN")} từ` : "Đang viết tiêu đề và mở bài")} />
      )}
    </div>
  );
}

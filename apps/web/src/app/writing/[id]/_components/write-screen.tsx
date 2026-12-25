"use client"; // step 1: one button, then the article appearing part by part

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { useStream } from "@/lib/use-stream";
import { button, primary, Problem, TaskLoading } from "../../../_components/ui";
import { MarkdownView } from "../../../my-assistant/_components/markdown-view";
import { ModelPicker, readStoredAiModel } from "../../_components/model-picker";
import { askReviewAfterRemount } from "./draft-editor";
import { ArticleDetailSchema, type ArticleDetail } from "../../_utils/article-contract";
import { INTRO, openBlocking, type LivePart } from "../_utils/draft-stream";
import { applyRunEvent, newRun, runPercent, WRITE_PHASES, type WriteRun } from "../_utils/write-run";

type Props = {
  detail: ArticleDetail;
  /** Start at once: the user already pressed "Viết bài" on the form. */
  autoStart: boolean;
  /** The automatic start is used up: this screen can come back later and must then wait for the button. */
  started: () => void;
  finished: (next: ArticleDetail) => void;
  running: (on: boolean) => void;
  /** `create`: there is no outline yet, so the AI makes one at once. */
  openOutline: (create: boolean) => void;
};

export function WriteScreen({ detail, autoStart, started, running: tellRunning, finished, openOutline }: Props) {
  const base = `writing/articles/${detail.id}`;
  const stream = useStream();
  const [run, setRun] = useState<WriteRun | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = useRef<WriteRun | null>(null);
  const frame = useRef(0);
  const stop = stream.abort;
  // Leaving the page leaves the job running on the server; only the drawing stops.
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  async function write() {
    const show = (next: WriteRun | null) => {
      running.current = next;
      // Words arrive many times per frame: draw once.
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => setRun(running.current));
    };
    setError(null);
    tellRunning(true);
    setRun((running.current = newRun(detail.outline !== null)));
    let next: ArticleDetail | null = null;
    let whole = false;
    let failure = "";
    const aiModel = readStoredAiModel();
    await stream.run(`${base}/write`, aiModel ? { aiModel } : {}, (name, data) => {
      if (name === "error") failure = (data as { message?: string }).message ?? "AI lỗi, hãy thử lại";
      if (name === "done") {
        const parsed = ArticleDetailSchema.safeParse((data as { detail?: unknown }).detail);
        if (parsed.success) [next, whole] = [parsed.data, true];
      }
      if (running.current) show(applyRunEvent(running.current, name, data));
    }, base);
    // Stopped or failed: whatever was written is saved, so read it back.
    if (!next) {
      try {
        next = await callBe(ArticleDetailSchema, base);
      } catch (cause) {
        failure ||= errorMessage(cause);
      }
    }
    show(null);
    setError(failure || null);
    tellRunning(false);
    if (next) {
      if (whole) askReviewAfterRemount(next.id, next.draftVersionId);
      finished(next);
    }
  }

  const start = useRef(write);
  useEffect(() => { start.current = write; });
  useEffect(() => {
    if (!autoStart) return;
    // Deferred so that React's double mount in development starts only one run.
    const timer = setTimeout(() => {
      started();
      void start.current();
    }, 0);
    return () => clearTimeout(timer);
  }, [autoStart, started]);

  const text = useCallback((index: number) => run?.parts[index], [run]);

  if (run) {
    const percent = runPercent(run);
    return (
      <div className="write-run">
        <section className="card flex flex-col gap-4" aria-label="AI đang viết bài">
          <ol className="write-phases">
            {WRITE_PHASES.map((label, i) => (
              <li key={label} data-state={i < run.phase ? "done" : i === run.phase ? "active" : "todo"} aria-current={i === run.phase ? "step" : undefined}>
                <span className="write-phase-bar" aria-hidden="true" />
                {label}
              </li>
            ))}
          </ol>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
            <div className="min-w-0 flex-1">
              <TaskLoading label={run.message} progress={percent} detail="Bạn có thể đóng trang. Bài vẫn được viết tiếp và nằm sẵn trong mục Bài viết." />
            </div>
            <button type="button" className={button} onClick={stop}>Dừng</button>
          </div>
        </section>
        {run.sections.length > 0 && (
          <article className="card draft-article flex flex-col gap-8" aria-label="Bài đang viết">
            <h2 className="text-3xl leading-tight font-semibold text-balance">{run.title}</h2>
            <LiveSection part={text(INTRO)} />
            {run.sections.map((section, i) => <LiveSection key={i} heading={section.heading} level={section.level} part={text(i)} />)}
          </article>
        )}
      </div>
    );
  }

  const blockers = detail.outline ? openBlocking(detail.outlineReport, detail.skips).length : 0;
  const needsOutline = blockers > 0 || !detail.outline;
  const reason = error ?? detail.runError;
  return (
    <section className="card write-start">
      <h2 className="text-2xl font-semibold text-balance">{blockers > 0 ? "Dàn ý cần bạn xem lại" : detail.outline ? "Dàn ý đã có, bài chưa viết" : "Bắt đầu từ dàn ý"}</h2>
      <p className="max-w-[56ch] text-muted">
        {blockers > 0
          ? `AI chưa tự sửa được ${blockers} lỗi trong dàn ý. Bạn xem lại rồi bấm viết bài.`
          : detail.outline ? "Xem lại dàn ý nếu cần, rồi cho AI viết. Thường mất vài phút, bạn không cần chờ ở trang này."
          : "AI lập dàn ý để bạn xem, sửa và duyệt. Duyệt xong AI mới viết bài."}
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <button type="button" className={`${primary} btn-lg`} onClick={needsOutline ? () => openOutline(!detail.outline) : () => void write()}>
          {blockers > 0 ? "Xem dàn ý" : detail.outline ? "Viết bài" : "Lập dàn ý"}
        </button>
        <ModelPicker kind="writing" compact />
      </div>
      {reason && <Problem message={`Lượt trước dừng vì: ${reason}`} />}
      {blockers === 0 && (
        <button type="button" className="text-link" onClick={detail.outline ? () => openOutline(false) : () => void write()}>{detail.outline ? "Xem và sửa dàn ý" : "Viết luôn, bỏ qua duyệt dàn ý"}</button>
      )}
    </section>
  );
}

/** One part being written. Finished parts read as they will on the website. */
const LiveSection = memo(function LiveSection({ heading, level = 2, part }: { heading?: string; level?: number; part?: LivePart }) {
  const Heading = level === 3 ? "h4" : "h3";
  return (
    <section className="flex flex-col gap-3">
      {heading && <Heading className={level === 3 ? "text-xl font-semibold" : "text-2xl font-semibold"}>{heading}</Heading>}
      {!part || !part.text ? (
        <div className="flex flex-col gap-2.5" aria-hidden="true">
          <div className="skeleton h-3.5 w-full" /><div className="skeleton h-3.5 w-11/12" /><div className="skeleton h-3.5 w-2/3" />
        </div>
      ) : part.state === "writing" ? (
        <p className="whitespace-pre-wrap">{part.text}<span className="progress-busy text-accent" aria-hidden="true">▍</span></p>
      ) : (
        <MarkdownView text={part.text} />
      )}
    </section>
  );
});

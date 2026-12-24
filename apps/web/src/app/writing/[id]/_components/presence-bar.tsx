"use client";

import { useEffect, useRef, useState } from "react";
import { button, field, TaskLoading } from "../../../_components/ui";
import { stopJob } from "@/lib/use-stream";
import { MAX_NAME, saveVisitorName, visitorName } from "@/lib/visitor";
import type { Presence } from "../../_utils/use-presence";

type Props = { articleId: number; presence: Presence; onFinished: () => void };

/** Who else has this article open, and the AI job another page (or this one before a reload) started. */
export function PresenceBar({ articleId, presence, onFinished }: Props) {
  const people = presence.people.filter((p) => p.articleId === articleId);
  const run = presence.runs.find((r) => r.articleId === articleId);
  const running = run !== undefined;
  const wasRunning = useRef(false);
  const finished = useRef(onFinished);
  useEffect(() => { finished.current = onFinished; });
  useEffect(() => {
    if (wasRunning.current && !running) finished.current();
    wasRunning.current = running;
  }, [running]);
  const [stopping, setStopping] = useState(false);
  const [naming, setNaming] = useState<string | null>(null);

  const cutOff = !run && presence.cutOff.includes(articleId);
  if (!run && !cutOff && people.length === 0) return null;
  const writer = people.find((p) => p.writing)?.name;
  const names = [...new Set(people.map((p) => p.name))];
  return (
    <section className="card flex flex-col gap-2" aria-label="Người đang dùng bài này">
      {run && (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <TaskLoading
              elapsed={run.seconds}
              label={run.message || "AI đang làm việc với bài này…"}
              detail={`${writer ? `${writer} đang chạy AI. ` : ""}Kết quả tự hiện khi xong, bạn chưa sửa được lúc này.`}
            />
          </div>
          <button type="button" className={button} disabled={stopping} onClick={() => {
            if (writer && !window.confirm(`${writer} đang chạy lượt này. Bạn vẫn muốn dừng?`)) return;
            setStopping(true);
            void stopJob(`writing/articles/${articleId}`).finally(() => setStopping(false));
          }}>Dừng</button>
        </div>
      )}
      {cutOff && (
        <p role="alert" className="text-sm text-danger">
          Lượt AI của bài này bị ngắt vì máy chủ khởi động lại. Phần đã lưu vẫn còn, bạn chạy lại bước đang dở là được.
        </p>
      )}
      {names.length > 0 && (
        <p className="text-sm text-muted" role="status">
          <strong className="font-semibold text-text">{names.join(", ")}</strong> cũng đang mở bài này. Nếu cả hai cùng sửa, bản lưu sau sẽ thay bản trước.
        </p>
      )}
      {names.length > 0 && (naming === null ? (
        <p className="text-sm text-muted">
          Người khác thấy bạn là “{visitorName()}”.{" "}
          <button type="button" className="link" onClick={() => setNaming(visitorName())}>Đổi tên</button>
        </p>
      ) : (
        <form className="flex flex-wrap gap-2" onSubmit={(event) => {
          event.preventDefault();
          saveVisitorName(naming);
          setNaming(null);
        }}>
          <input autoFocus aria-label="Tên của bạn" className={field} maxLength={MAX_NAME} value={naming} onChange={(e) => setNaming(e.target.value)} />
          <button type="submit" className={button}>Lưu tên</button>
        </form>
      ))}
    </section>
  );
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ClaudeStreamEventSchema, ClaudeThreadSchema, type ClaudeThread } from "@seo/shared";
import { errorMessage } from "@/lib/be-client";
import { readSse } from "@/lib/sse";
import { applyEvent, EMPTY_ANSWER, type LiveAnswer } from "./live-answer";
import { ownerHeaders, type OwnerCall } from "./owner-call";

const MAX_DROPS = 5;

/** Loads one conversation and follows the answer being written, across reloads and dropped connections. */
export function useConversation(id: string | null, password: string, call: OwnerCall, onSettled: () => void) {
  const [thread, setThread] = useState<ClaudeThread | null>(null);
  const [live, setLive] = useState<LiveAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turn, setTurn] = useState(0);
  const settled = useRef(onSettled);
  useEffect(() => {
    settled.current = onSettled;
  });

  useEffect(() => {
    if (!id) return;
    const gone = new AbortController();
    let frame = 0;
    let answer = EMPTY_ANSWER;
    // Many small pieces arrive per frame; the screen needs one update.
    const show = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        setLive(answer);
      });
    };

    /** True when the answer is complete, false when the connection was cut. */
    async function follow(): Promise<boolean> {
      const response = await fetch(`/api/be/claude-cli/threads/${id}/stream`, {
        headers: ownerHeaders(password),
        cache: "no-store",
        signal: gone.signal,
      });
      if (!response.ok || !response.body) return false;
      let done = false;
      await readSse(response.body, (raw) => {
        const event = ClaudeStreamEventSchema.safeParse(raw);
        if (!event.success) return;
        if (event.data.name === "done") done = true;
        answer = applyEvent(answer, event.data);
        show();
      });
      return done;
    }

    async function load() {
      setError(null);
      try {
        let next = await call(ClaudeThreadSchema, `threads/${id}`);
        if (gone.signal.aborted) return;
        setThread(next);
        if (next.running) {
          setLive(answer);
          for (let drops = 0; !gone.signal.aborted; ) {
            const before = answer.text.length;
            if (await follow().catch(() => false)) break;
            drops = answer.text.length > before ? 0 : drops + 1;
            if (drops >= MAX_DROPS) throw new Error("Mất kết nối tới máy chủ. Câu trả lời vẫn đang được viết, tải lại trang để xem tiếp.");
            await new Promise((resolve) => setTimeout(resolve, 1000 * drops + 300));
          }
          if (gone.signal.aborted) return;
          next = await call(ClaudeThreadSchema, `threads/${id}`);
          if (gone.signal.aborted) return;
          setThread(next);
          settled.current();
        }
      } catch (cause) {
        if (!gone.signal.aborted) setError(errorMessage(cause));
      }
      cancelAnimationFrame(frame);
      if (!gone.signal.aborted) setLive(null);
    }
    void load();
    return () => {
      gone.abort();
      cancelAnimationFrame(frame);
    };
  }, [id, password, call, turn]);

  const current = thread && thread.id === id ? thread : null;
  return {
    thread: current,
    live: current ? live : null,
    error,
    /** Call after a question was sent. */
    refresh: useCallback(() => setTurn((n) => n + 1), []),
  };
}

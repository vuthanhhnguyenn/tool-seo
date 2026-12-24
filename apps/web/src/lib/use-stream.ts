"use client";

import { ErrorResponseSchema } from "@seo/shared";
import { useCallback, useRef, useState } from "react";
import { aiModelHeaders } from "./ai-model";
import { myClaudeHeaders } from "./my-claude";
import { readSse } from "./sse";

export function useStream() {
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const abort = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  const run = useCallback(async (path: string, body: unknown, on: (name: string, data: unknown) => void) => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);

    try {
      await postStream(path, body, controller.signal, on);
    } finally {
      // A newer run may already be going: only the latest one ends the busy state.
      if (abortRef.current === controller || abortRef.current === null) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  }, []);

  return { run, busy, abort };
}

const CUT_OFF = "Máy chủ vừa khởi động lại hoặc mất mạng nên lượt này bị dừng. Đợi khoảng 1 phút rồi bấm lại.";

/** One independent POST. The caller owns its lifetime. */
export async function postStream(path: string, body: unknown, signal: AbortSignal, on: (name: string, data: unknown) => void) {
  let started = false;
  let ended = false;
  try {
    const response = await fetch(`/api/be/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...aiModelHeaders(path), ...myClaudeHeaders(path) },
      body: JSON.stringify(body),
      signal,
      cache: "no-store",
    });

    if (!response.ok) {
      const json: unknown = await response.json().catch(() => null);
      const parsed = ErrorResponseSchema.safeParse(json);
      const message = parsed.success ? parsed.data.message : `BE trả về lỗi ${response.status}`;
      on("error", { message, status: response.status });
      return;
    }

    if (!response.body) {
      on("error", { message: "Không nhận được luồng dữ liệu từ máy chủ" });
      return;
    }

    started = true;
    await readSse(response.body, ({ name, data }) => {
      if (name === "done" || name === "error") ended = true;
      if (!signal.aborted) on(name, data);
    });
    // Every run ends with done or error, so silence means the server went away.
    if (!ended && !signal.aborted) on("error", { message: CUT_OFF });
  } catch (cause) {
    if (signal.aborted || (cause instanceof Error && cause.name === "AbortError")) return;
    if (ended) return;
    // The browser words a lost connection in English and differently each time.
    if (started || cause instanceof TypeError) return on("error", { message: CUT_OFF });
    on("error", { message: cause instanceof Error ? cause.message : "Lỗi kết nối luồng dữ liệu" });
  }
}

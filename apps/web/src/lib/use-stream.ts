"use client";

import { ErrorResponseSchema } from "@seo/shared";
import { useCallback, useRef, useState } from "react";
import { parseSse } from "./sse";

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
      const response = await fetch(`/api/be/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
        cache: "no-store",
      });

      if (!response.ok) {
        const json: unknown = await response.json().catch(() => null);
        const parsed = ErrorResponseSchema.safeParse(json);
        const message = parsed.success ? parsed.data.message : `BE trả về lỗi ${response.status}`;
        on("error", { message });
        return;
      }

      if (!response.body) {
        on("error", { message: "Không nhận được luồng dữ liệu từ máy chủ" });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const { events, rest } = parseSse(buffer);
        buffer = rest;
        for (const ev of events) on(ev.name, ev.data);
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        const { events } = parseSse(buffer + "\n\n");
        for (const ev of events) on(ev.name, ev.data);
      }
    } catch (cause) {
      if (cause instanceof Error && cause.name === "AbortError") return;
      on("error", { message: cause instanceof Error ? cause.message : "Lỗi kết nối luồng dữ liệu" });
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

"use client";

import { ErrorResponseSchema } from "@seo/shared";
import { useCallback, useRef, useState } from "react";
import { aiModelHeaders } from "./ai-model";
import { myClaudeHeaders, readyForAi } from "./my-claude";
import { readSse } from "./sse";

export function useStream() {
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const articleRef = useRef<string | undefined>(undefined);

  const abort = useCallback(() => {
    const controller = abortRef.current;
    abortRef.current = null;
    const article = articleRef.current;
    if (!article) return controller?.abort();
    // The job lives on the server: it is over once the server says so, and what it wrote is then saved.
    void stopJob(article).finally(() => controller?.abort());
  }, []);

  const run = useCallback(async (path: string, body: unknown, on: (name: string, data: unknown) => void, article?: string) => {
    abortRef.current?.abort();
    articleRef.current = article;
    const controller = new AbortController();
    abortRef.current = controller;
    setBusy(true);

    try {
      await postStream(path, body, controller.signal, (name, data) => {
        // Between pressing stop and the server stopping, the end of the stream is not a failure.
        if (abortRef.current !== null || name !== "error") on(name, data);
      }, article);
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

export const stopJob = (article: string) =>
  fetch(`/api/be/${article}/run/stop`, { method: "POST" }).catch(() => undefined);

const CUT_OFF = "Máy chủ vừa khởi động lại nên lượt này bị dừng. Đợi khoảng 1 phút rồi bấm lại.";
const NO_NETWORK = "Mất kết nối quá lâu. Lượt AI có thể vẫn đang chạy, hãy tải lại trang để xem.";
/** The server sends a sign of life every 5 seconds, so a longer silence means the connection is dead. */
const SILENCE_MS = 15_000;
/** Signs of life but no news for this long: ask again from where we are, in case the end was lost on the way. */
const NO_NEWS_MS = 45_000;
const RETRY_MS = 3_000;
const GIVE_UP_MS = 120_000;

/** Articles whose AI job this page is showing itself. */
const following = new Set<string>();
export const isFollowing = (article: string) => following.has(article);

type OnEvent = (name: string, data: unknown) => void;

/** One independent POST. The caller owns its lifetime.
 *
 *  With `article` (its path), the job keeps running on the server without this page: a lost connection is
 *  picked up again where it stopped, as phones cut it whenever the user switches apps. */
export async function postStream(path: string, body: unknown, signal: AbortSignal, on: OnEvent, article?: string) {
  if (article) following.add(article);
  try {
    await follow(path, body, signal, on, article);
  } finally {
    if (article) following.delete(article);
  }
}

async function follow(path: string, body: unknown, signal: AbortSignal, on: OnEvent, article?: string) {
  let received = 0;
  let ended = false;
  const read = async (response: Response, connection: AbortController) => {
    if (!response.body) throw new TypeError("Không nhận được luồng dữ liệu từ máy chủ");
    let silence = setTimeout(() => connection.abort(), SILENCE_MS);
    let noNews = article ? setTimeout(() => connection.abort(), NO_NEWS_MS) : undefined;
    const heard = () => {
      clearTimeout(silence);
      silence = setTimeout(() => connection.abort(), SILENCE_MS);
    };
    try {
      await readSse(response.body, ({ name, data }) => {
        received++;
        clearTimeout(noNews);
        if (article) noNews = setTimeout(() => connection.abort(), NO_NEWS_MS);
        if (name === "done" || name === "error") ended = true;
        if (!signal.aborted) on(name, data);
      }, article ? heard : undefined);
    } finally {
      clearTimeout(silence);
      clearTimeout(noNews);
    }
  };
  const connect = (url: string, init?: RequestInit) => {
    const connection = new AbortController();
    // Only a job that can be picked up again is cut for being silent.
    const linked = article ? AbortSignal.any([signal, connection.signal]) : signal;
    return fetch(`/api/be/${url}`, { ...init, signal: linked, cache: "no-store" }).then((response) => ({ response, connection }));
  };

  let started = false;
  try {
    const ready = readyForAi(path, "POST");
    if (ready) await ready;
    if (signal.aborted) return;
    const { response, connection } = await connect(path, {
      method: "POST",
      headers: { "content-type": "application/json", ...aiModelHeaders(path), ...myClaudeHeaders(path) },
      body: JSON.stringify(body),
    });
    if (!response.ok) return on("error", { message: await refusal(response), status: response.status });
    started = true;
    await read(response, connection);
  } catch (cause) {
    if (signal.aborted) return;
    if (!article || !started) {
      const lost = cause instanceof TypeError || (cause instanceof Error && cause.name === "AbortError");
      return on("error", { message: lost ? "Không kết nối được máy chủ. Hãy kiểm tra mạng rồi thử lại." : cause instanceof Error ? cause.message : "Lỗi kết nối luồng dữ liệu" });
    }
  }

  // Every job of an article ends with done or error; anything else is a lost connection.
  let lostSince = Date.now();
  while (article && !ended && !signal.aborted) {
    const before = received;
    try {
      const { response, connection } = await connect(`${article}/run?start=${received}`);
      if (response.status === 404) return on("error", { message: CUT_OFF });
      if (response.ok) await read(response, connection);
      if (response.ok) lostSince = Date.now();
    } catch {
      if (received > before) lostSince = Date.now();
    }
    if (ended || signal.aborted) return;
    if (Date.now() - lostSince > GIVE_UP_MS) return on("error", { message: NO_NETWORK });
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, RETRY_MS);
      signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
  }
}

async function refusal(response: Response) {
  const parsed = ErrorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data.message : `BE trả về lỗi ${response.status}`;
}

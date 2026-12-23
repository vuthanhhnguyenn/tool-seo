"use client"; // loads BE data in the browser with loading, error and reload

import { useCallback, useEffect, useState } from "react";
import { callBe, errorMessage } from "./be-client";

type Schema<T> = { parse(data: unknown): T };

/** Answers of the lists already opened, until the page is reloaded. By schema too: pages read different parts of one answer. */
const kept = new WeakMap<object, Map<string, unknown>>();

/** When `path` changes, `data` stays the old one until the new answer comes: compare `dataPath` where that matters.
 *  `pollMs` keeps reloading while `poll(data)` is true. Pass `null` path to stay idle. */
export function useLoad<T>(schema: Schema<T>, path: string | null, poll?: (data: T) => boolean, pollMs = 2000, keep = false) {
  const [loaded, setLoaded] = useState<{ path: string; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (path === null) return;
    const targetPath = path;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let again = true;
      try {
        const next = await callBe(schema, targetPath);
        if (!active) return;
        if (keep) kept.set(schema, (kept.get(schema) ?? new Map()).set(targetPath, next));
        setLoaded({ path: targetPath, data: next });
        setError(null);
        again = poll?.(next) ?? false;
      } catch (cause) {
        if (!active) return;
        setError(errorMessage(cause));
        again = poll !== undefined;
      }
      if (again) timer = setTimeout(load, pollMs);
    }
    load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // `schema` and `poll` are module level constants in every caller.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, pollMs, keep]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  const answers = keep ? kept.get(schema) : undefined;
  const old = path !== null && loaded?.path !== path && answers?.has(path);
  return {
    data: path === null ? null : old ? (answers?.get(path) as T) : (loaded?.data ?? null),
    /** The path `data` was loaded from. */
    dataPath: old ? path : (loaded?.path ?? null),
    error: path === null ? null : error,
    reload,
  };
}

/** `useLoad` that shows the last answer at once when a page is opened again, and refreshes it behind the scenes.
 *  Only for lists: an editor that starts from old data would save it over newer text. */
export const useList = <T,>(schema: Schema<T>, path: string | null) => useLoad(schema, path, undefined, 2000, true);

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** For calls whose answer the page does not need. */
export const anything = { parse: (data: unknown) => data };

"use client"; // loads BE data in the browser with loading, error and reload

import { useCallback, useEffect, useState } from "react";
import { callBe, errorMessage } from "./be-client";

type Schema<T> = { parse(data: unknown): T };

/** When `path` changes, `data` stays the old one until the new answer comes: compare `dataPath` where that matters.
 *  `pollMs` keeps reloading while `poll(data)` is true. Pass `null` path to stay idle. */
export function useLoad<T>(schema: Schema<T>, path: string | null, poll?: (data: T) => boolean, pollMs = 2000) {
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
  }, [path, tick, pollMs]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  return {
    data: path === null ? null : (loaded?.data ?? null),
    /** The path `data` was loaded from. */
    dataPath: loaded?.path ?? null,
    error: path === null ? null : error,
    reload,
  };
}

export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

/** For calls whose answer the page does not need. */
export const anything = { parse: (data: unknown) => data };

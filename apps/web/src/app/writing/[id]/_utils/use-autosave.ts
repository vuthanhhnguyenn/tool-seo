"use client"; // saves the latest value a moment after the last change, one request at a time

import { useCallback, useEffect, useRef, useState } from "react";

export type SaveState = "saved" | "waiting" | "saving" | "failed";

const activeFlushers = new Set<() => Promise<boolean>>();

export async function flushPendingAutosaves() {
  const results = await Promise.all([...activeFlushers].map((flush) => flush()));
  return results.every(Boolean);
}

export function useAutosave<T>(save: (value: T) => Promise<void>, delay = 1500) {
  const [state, setState] = useState<SaveState>("saved");
  const pending = useRef<{ value: T; revision: number } | null>(null);
  const latest = useRef(0);
  const saved = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveRef = useRef(save);

  useEffect(() => {
    saveRef.current = save;
  }, [save]);

  /** Saves now whatever is still waiting; false when it could not be saved. */
  const flush = useCallback(async () => {
    for (;;) {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      const next = pending.current;
      if (next) {
        pending.current = null;
        chain.current = chain.current.then(async () => {
          setState("saving");
          try {
            await saveRef.current(next.value);
            saved.current = next.revision;
            if (latest.current === next.revision) setState("saved");
            return true;
          } catch {
            // A newer revision may already be queued even when pending is empty.
            if (latest.current === next.revision) {
              pending.current = next;
              setState("failed");
            }
            return false;
          }
        });
      }

      if (!(await chain.current)) return false;
      if (!pending.current && saved.current === latest.current) return true;
    }
  }, []);

  const schedule = useCallback(
    (value: T) => {
      pending.current = { value, revision: ++latest.current };
      setState("waiting");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, delay);
    },
    [delay, flush],
  );

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (saved.current === latest.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    activeFlushers.add(flush);
    return () => {
      window.removeEventListener("beforeunload", warn);
      activeFlushers.delete(flush);
      void flush();
    };
  }, [flush]);

  return { state, schedule, flush };
}

export const SAVE_LABEL: Record<SaveState, string> = {
  saved: "Đã lưu",
  waiting: "Chưa lưu",
  saving: "Đang lưu…",
  failed: "Chưa lưu được",
};

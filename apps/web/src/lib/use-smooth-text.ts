"use client";

import { useEffect, useRef, useState } from "react";

const FRAME_MS = 33;
/** Text waiting to be shown is gone in about this long, however much arrived at once. */
const CATCH_UP_MS = 280;
const CHARS_PER_MS = 0.05;

export function reveal(shown: string, target: string, ms: number): string {
  // Another text: the answer started over.
  if (!target.startsWith(shown)) return target;
  const left = target.length - shown.length;
  return target.slice(0, shown.length + Math.ceil(Math.max(ms * CHARS_PER_MS, (left * ms) / CATCH_UP_MS)));
}

/** Text from the AI comes in bursts; this lets it flow at an even pace. */
export function useSmoothText(target: string): string {
  const [shown, setShown] = useState(target);
  const now = useRef(shown);
  useEffect(() => {
    if (now.current === target) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let last = performance.now();
    let frame = requestAnimationFrame(function step(time) {
      const passed = time - last;
      if (still || passed >= FRAME_MS) {
        last = time;
        now.current = still ? target : reveal(now.current, target, Math.min(passed, 100));
        setShown(now.current);
      }
      if (now.current !== target) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

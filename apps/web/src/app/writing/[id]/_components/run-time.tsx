"use client";

import { useEffect, useState } from "react";
import { MY_CLAUDE, useMyClaude } from "../../_components/model-picker";
import { trackWait } from "../../_utils/article-form";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** Shown while the AI works: a long wait without a sign of life reads as a hang. */
export function RunTime() {
  const [seconds, setSeconds] = useState(0);
  const model = useMyClaude();
  useEffect(() => trackWait(Date.now(), setSeconds), []);
  const name = MY_CLAUDE.find((m) => m.id === model)?.name;
  const usual = model === "opus" ? `${name} viết kỹ nên thường mất 1 đến 3 phút.` : "Thường mất dưới 2 phút.";
  return (
    <>
      {/* Read out once, not every second. */}
      <span aria-hidden="true" className="tabular-nums">Đã chạy {clock(seconds)}. </span>
      {usual}
    </>
  );
}

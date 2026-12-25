"use client";

import { useEffect, useState } from "react";
import { findPastReading, type PastReading } from "../_utils/top-reading";
import { useMyClaude } from "./model-picker";

/** The top pages may already be read for this keyword, on either writing page: that reading is paid for. */
export function usePastReading(keyword: string, enabled: boolean) {
  const [looked, setLooked] = useState<{ keyword: string; found: PastReading | null } | null>(null);
  const [readAgain, setReadAgain] = useState(false);
  const now = keyword.trim();
  useEffect(() => {
    if (!enabled || !now) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void findPastReading(now).then((found) => {
        if (!active) return;
        setLooked({ keyword: now, found });
        setReadAgain(false);
      });
    }, 600);
    return () => { active = false; window.clearTimeout(timer); };
  }, [enabled, now]);

  return {
    past: enabled && looked?.keyword === now ? looked.found : null,
    readAgain,
    setReadAgain,
    /** The run to write from, or null to read the pages again. Looks it up when the button was pressed before the search ended. */
    async use(wanted: string): Promise<number | null> {
      if (readAgain) return null;
      const found = looked?.keyword === wanted ? looked.found : await findPastReading(wanted);
      return found?.runId ?? null;
    },
    /** Pressing the button again uses this reading. */
    remember(wanted: string, runId: number) {
      setLooked({ keyword: wanted, found: { runId, readAt: new Date().toISOString() } });
      setReadAgain(false);
    },
  };
}

export function PastReadingChoice({ reading, disabled }: { reading: ReturnType<typeof usePastReading>; disabled: boolean }) {
  if (!reading.past) return null;
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5 size-4" checked={!reading.readAgain} disabled={disabled} onChange={(e) => reading.setReadAgain(!e.target.checked)} />
      <span>
        <span className="font-medium">Dùng lại kết quả đã đọc ngày {new Date(reading.past.readAt).toLocaleDateString("vi-VN")}</span>
        <span className="block text-xs text-muted">Không phải chờ và không tốn lượt tra Google. Bỏ chọn nếu muốn đọc lại từ đầu.</span>
      </span>
    </label>
  );
}

/** Each page read is a call of its own, so the owner's Claude plan goes fast on this step. */
export function ReadingCostHint() {
  return useMyClaude("competitors") && (
    <p className="text-xs text-muted">Claude của bạn đọc tới 20 trang cho mỗi từ khóa nên tốn nhiều lượt trong gói. Chọn Gemini ở ô AI đọc bài top để dành lượt Claude cho dàn ý và bài viết.</p>
  );
}

"use client";

import type { Intent } from "@seo/shared";

export type IntentShareItem = {
  intent: Intent;
  label: string;
  count: number;
  pct: number;
  color: string;
};

export type SummaryChecklistItem = {
  tone: "good" | "warn";
  text: string;
};

export const INTENT_SHARE_META: Record<
  Intent,
  { label: string; color: string }
> = {
  informational: { label: "Info", color: "var(--accent)" },
  commercial: { label: "Thương mại", color: "color-mix(in srgb, var(--accent) 55%, var(--surface))" },
  transactional: { label: "Trans", color: "var(--text)" },
  navigational: { label: "Nav", color: "var(--muted)" },
};

/** Đồng hồ bán nguyệt SVG (0–100) dùng chung cho cả Nghiên cứu từ khóa & Nghiên cứu đối thủ. */
export function ScoreGauge({
  score,
  tone,
  label = "Điểm cơ hội",
}: {
  score: number;
  tone: "high" | "moderate" | "low";
  /** Read aloud before the score, e.g. "Điểm SEO onpage". */
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, score));
  const arcLength = Math.PI * 64;
  const dashOffset = arcLength * (1 - clamped / 100);
  const stroke =
    tone === "high" ? "var(--ok)" : tone === "moderate" ? "var(--warn)" : "var(--danger)";

  return (
    <div className="relative mx-auto flex w-48 flex-col items-center">
      <svg
        viewBox="0 0 160 95"
        className="h-28 w-44 overflow-visible"
        aria-label={`${label} ${clamped} trên 100`}
      >
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke="var(--line)"
          strokeWidth="12"
          strokeLinecap="round"
        />
        <path
          d="M 16 80 A 64 64 0 0 1 144 80"
          fill="none"
          stroke={stroke}
          strokeWidth="12"
          strokeLinecap="round"
          strokeDasharray={arcLength}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="-mt-11 text-center">
        <div className="text-3xl font-semibold leading-none text-text">
          {clamped}
        </div>
        <div className="mt-1 text-xs font-medium text-muted">/ 100</div>
      </div>
    </div>
  );
}

/** Thanh tỷ lệ Intent nhiều màu kiểu AIKTP dùng chung cho cả 2 module. */
export function IntentBreakdownBar({
  items,
  emptyLabel = "Chưa có dữ liệu intent",
}: {
  items: IntentShareItem[];
  emptyLabel?: string;
}) {
  const nonZero = items.filter((s) => s.pct > 0);
  return (
    <div>
      <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-raised">
        {nonZero.map((seg) => (
          <div
            key={seg.intent}
            style={{ width: `${seg.pct}%`, backgroundColor: seg.color }}
            title={`${seg.label}: ${seg.pct}% (${seg.count})`}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-2 gap-y-0.5 text-xs text-muted">
        {nonZero.length > 0 ? (
          nonZero.slice(0, 3).map((s) => (
            <span key={s.intent} className="inline-flex items-center gap-1">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              {s.pct}% {s.label}
            </span>
          ))
        ) : (
          <span className="text-muted">{emptyLabel}</span>
        )}
      </div>
    </div>
  );
}

/** Danh sách nhận định 4 dòng dưới đồng hồ điểm. */
export function SummaryChecklist({
  items,
}: {
  items: SummaryChecklistItem[];
}) {
  return (
    <ul className="mt-5 space-y-2.5 text-xs text-muted">
      {items.map((item, idx) => (
        <li key={idx} className="flex items-start gap-2">
          <span
            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
              item.tone === "good"
                ? "bg-ok/8 text-ok"
                : "bg-warn/8 text-warn"
            }`}
          >
            {item.tone === "good" ? "✓" : "!"}
          </span>
          <span className="leading-4">{item.text}</span>
        </li>
      ))}
    </ul>
  );
}

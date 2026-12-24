"use client";

import { useEffect, useState } from "react";
import { clock, duration, pastLabel, pushTrail, type TrailItem } from "../_utils/trail";

const SHOWN = 4;

/** Counts on from `from` seconds, for as long as it is on the page. */
export function Elapsed({ from = 0 }: { from?: number }) {
  const [start] = useState(() => Date.now() - from * 1000);
  const [now, setNow] = useState(start + from * 1000);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  // Not read out every second.
  return <span aria-hidden="true" className="tabular-nums">{clock(Math.max(0, (now - start) / 1000))}</span>;
}

export function StepMark({ state }: { state: "running" | "done" | "failed" }) {
  if (state === "running") return <span className="step-mark" aria-hidden="true"><span className="spinner" /></span>;
  return (
    <span className={`step-mark ${state === "done" ? "text-ok" : "text-danger"}`}>
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path className="step-draw" pathLength={1} d={state === "done" ? "M5 12.5l4.5 4.5L19 7.5" : "M7 7l10 10M17 7L7 17"} />
      </svg>
      <span className="sr-only">{state === "done" ? "Xong:" : "Không làm được:"}</span>
    </span>
  );
}

/** Remembers each label a job went through while it is on the page. */
function useTrail(label: string): TrailItem[] {
  const [trail, setTrail] = useState<TrailItem[]>(() => pushTrail([], label, Date.now()));
  const [seen, setSeen] = useState(label);
  useEffect(() => {
    if (seen === label) return;
    const timer = setTimeout(() => {
      setSeen(label);
      setTrail((all) => pushTrail(all, label, Date.now()));
    });
    return () => clearTimeout(timer);
  }, [label, seen]);
  return trail;
}

type Props = {
  label: string;
  detail?: React.ReactNode;
  progress?: number;
  /** Seconds it was already running when this page opened. */
  elapsed?: number;
  /** What the server remembers; without it, what this page has seen. */
  trail?: TrailItem[];
};

/** A long job: what it does now, how far it is, how long it took, and what is already done. */
export function TaskLoading({ label, detail, progress, elapsed, trail }: Props) {
  const seen = useTrail(label);
  const items = trail?.length ? trail : seen;
  const [all, setAll] = useState(false);
  const done = items.slice(0, -1).map((item, i) => ({ ...item, ms: items[i + 1].at - item.at }));
  const hidden = all ? 0 : Math.max(0, done.length - SHOWN);
  const value = progress === undefined ? undefined : Math.max(0, Math.min(100, Math.round(progress)));
  return (
    <div className="task-loading" aria-busy="true">
      <div className="task-loading-heading">
        <span className="step-mark text-accent" aria-hidden="true"><span className="spinner" /></span>
        <span role="status" className="min-w-0 flex-1">
          <span key={label.replace(/[\d.,]+/g, "#")} className="task-loading-label">{label}</span>
        </span>
        <span className="task-loading-time">
          {value !== undefined && <span className="task-loading-value">{value}%</span>}
          <Elapsed from={elapsed} />
        </span>
      </div>
      <div
        className="task-loading-track"
        role="progressbar"
        aria-label="Tiến độ"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
      >
        <span
          className={value === undefined ? "task-loading-fill task-loading-indeterminate" : "task-loading-fill"}
          style={value === undefined ? undefined : { transform: `scaleX(${value / 100})` }}
        />
      </div>
      {detail && <div className="task-loading-detail">{detail}</div>}
      {done.length > 0 && (
        <ol className="step-list">
          {hidden > 0 && (
            <li>
              <button type="button" className="link min-h-8 pointer-coarse:min-h-11" onClick={() => setAll(true)}>Xem {hidden} bước trước</button>
            </li>
          )}
          {done.slice(hidden).map((item) => (
            <li key={item.at + item.label} className="step-row">
              <StepMark state="done" />
              <span className="min-w-0 flex-1">{pastLabel(item.label)}</span>
              <span className="step-time">{duration(item.ms)}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

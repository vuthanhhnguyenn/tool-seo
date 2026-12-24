"use client";

import { useState } from "react";
import type { ClaudeLiveStep, ClaudeStep } from "@seo/shared";
import { Elapsed, StepMark } from "../../_components/task-progress";
import { duration } from "../../_utils/trail";
import { groupSteps, stepsSummary } from "../_utils/steps";
import { Icon } from "./icon";

const SHOWN = 5;

function Step({ step, times, running = false }: { step: ClaudeStep; times: number; running?: boolean }) {
  if (step.kind === "note") return <li className="step-row pl-7 text-text">{step.title}</li>;
  return (
    <li className="step-row">
      <StepMark state={running ? "running" : step.ok ? "done" : "failed"} />
      <span className="min-w-0 flex-1">
        <span className={step.ok ? "text-text" : "text-danger"}>{step.title}</span>
        {times > 1 && ` ${times} lần`}
        {step.detail && <span className="block text-[13px] leading-5">{step.detail}</span>}
      </span>
      <span className="step-time">{duration(step.ms ?? 0)}</span>
    </li>
  );
}

/** What Claude has done so far for the answer being written. */
export function LiveSteps({ steps }: { steps: ClaudeLiveStep[] }) {
  const [all, setAll] = useState(false);
  const rows = groupSteps(steps);
  const hidden = all ? 0 : Math.max(0, rows.length - SHOWN);
  if (rows.length === 0) return null;
  return (
    <ol className="step-list step-live" aria-label="Các bước Claude đã làm">
      {hidden > 0 && (
        <li>
          <button type="button" className="link min-h-8 pointer-coarse:min-h-11" onClick={() => setAll(true)}>Xem {hidden} bước trước</button>
        </li>
      )}
      {rows.slice(hidden).map((step) => <Step key={step.id} step={step} times={step.times} running={step.running} />)}
    </ol>
  );
}

/** What Claude is doing at this moment. */
export function Now({ label, detail, ms }: { label: string; detail?: string; ms: number }) {
  return (
    <div className="step-row text-[15px]">
      <span className="step-mark text-accent" aria-hidden="true"><span className="spinner" /></span>
      <span role="status" className="min-w-0 flex-1">
        <span key={label.replace(/[\d.,]+/g, "#")} className="task-loading-label">{label}</span>
        {detail && <span className="block text-[13px] leading-5 text-muted">{detail}</span>}
      </span>
      {/* The server says how long it has been going, also after a reload. */}
      <span className="step-time text-muted"><Elapsed key={ms} from={ms / 1000} /></span>
    </div>
  );
}

/** What Claude really did, as the tool recorded it, folded away once the answer is there. */
export function DoneSteps({ steps, ms }: { steps: ClaudeStep[]; ms?: number }) {
  return (
    <details className="group/steps text-sm text-muted">
      <summary className="flex min-h-8 pointer-coarse:min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 transition-colors hover:text-text">
        <Icon name="check" size={15} />
        {stepsSummary(steps, ms)}
        <span className="transition-transform duration-200 group-open/steps:rotate-180"><Icon name="down" size={14} /></span>
      </summary>
      <ol className="step-list mt-1">
        {groupSteps(steps).map((step, i) => <Step key={i} step={step} times={step.times} />)}
      </ol>
    </details>
  );
}

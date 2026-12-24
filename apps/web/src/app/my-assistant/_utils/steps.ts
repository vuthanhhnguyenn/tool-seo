import type { ClaudeRunRef, ClaudeStep } from "@seo/shared";
import { duration } from "../../_utils/trail";

/** The same thing done again right after shows once, with how many times. */
export function groupSteps<T extends ClaudeStep>(steps: T[]): (T & { times: number })[] {
  return steps.reduce<(T & { times: number })[]>((all, step) => {
    const last = all.at(-1);
    if (last && last.title === step.title && last.detail === step.detail && last.ok === step.ok) {
      all[all.length - 1] = { ...last, ms: (last.ms ?? 0) + (step.ms ?? 0), times: last.times + 1 };
      return all;
    }
    return [...all, { ...step, times: 1 }];
  }, []);
}

export function stepsSummary(steps: ClaudeStep[], ms?: number): string {
  const real = steps.filter((s) => s.kind !== "note");
  const failed = real.filter((s) => !s.ok).length;
  const time = duration(ms ?? 0);
  return `Đã làm ${real.length} bước${time && ` trong ${time}`}${failed ? `, ${failed} bước không làm được` : ""}`;
}

/** Runs started for an answer; one started again is followed by its newest job. */
export function startedRuns(steps: ClaudeStep[]): ClaudeRunRef[] {
  const runs = new Map<string, ClaudeRunRef>();
  for (const { run } of steps) if (run) runs.set(`${run.type}:${run.id}`, run);
  return [...runs.values()];
}

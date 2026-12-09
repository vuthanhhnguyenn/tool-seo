import type { RunStatus } from "@seo/shared";

export const STEPS = ["Thu thập", "Lọc", "Gom cụm"];

export type StepState = "done" | "active" | "todo";

// The last three statuses only appear on runs made before grouping became the final step.
const AT: Record<Exclude<RunStatus, "done" | "failed">, number> = {
  collecting: 0,
  filtering: 1,
  awaiting_budget: 2,
  searching: 2,
  clustering: 2,
};

/** A failed run does not say where it stopped, so nothing is claimed. */
export function stepStates(status: RunStatus): StepState[] {
  if (status === "done") return STEPS.map(() => "done");
  if (status === "failed") return STEPS.map(() => "todo");
  return STEPS.map((_, i) => (i < AT[status] ? "done" : i === AT[status] ? "active" : "todo"));
}

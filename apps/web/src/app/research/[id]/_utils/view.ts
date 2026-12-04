import type { RunStatus } from "@seo/shared";

export const STEPS = ["Thu thập", "Lọc", "Tra Google", "Phân cụm"];

export type StepState = "done" | "active" | "todo";

const AT: Record<Exclude<RunStatus, "done" | "failed">, number> = {
  collecting: 0,
  filtering: 1,
  awaiting_budget: 2,
  searching: 2,
  clustering: 3,
};

/** A failed run does not say where it stopped, so nothing is claimed unless it was searched. */
export function stepStates(status: RunStatus, searched: boolean): StepState[] {
  if (status === "done") return STEPS.map(() => "done");
  if (status === "failed") return STEPS.map((_, i) => (searched && i < 3 ? "done" : "todo"));
  return STEPS.map((_, i) => (i < AT[status] ? "done" : i === AT[status] ? "active" : "todo"));
}

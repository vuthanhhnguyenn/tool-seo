export const WRITING_STEPS = ["Dàn ý", "Viết", "Kiểm tra", "Duyệt và xuất"] as const;

export type StepState = "done" | "active" | "todo";
export type Tab = "outline" | "draft" | "export";

type Input = { tab: Tab; hasDraft: boolean; outlineApproved: boolean; blockers: number; approved: boolean };

/** One entry per step: its state and whether the user can open it. */
export function articleSteps({ tab, hasDraft, outlineApproved, blockers, approved }: Input): { state: StepState; enabled: boolean }[] {
  const at = tab === "outline" ? 0 : tab === "draft" ? 1 : 3;
  const done = [outlineApproved || hasDraft, hasDraft, hasDraft && blockers === 0, approved];
  const enabled = [true, hasDraft, hasDraft, hasDraft];
  return WRITING_STEPS.map((_, i) => ({
    state: i === at ? "active" : done[i] ? "done" : "todo",
    enabled: enabled[i],
  }));
}

/** Words, sections and FAQ items of a draft document, for the status line of the header. */
export function draftStats(doc: { draft: { intro: string; sections: { text: string }[] }; faq: unknown[] } | null | undefined) {
  if (!doc) return null;
  const { intro, sections } = doc.draft;
  const words = [intro, ...sections.map((s) => s.text)].reduce((n, t) => n + t.split(/\s+/).filter(Boolean).length, 0);
  return { words, sections: sections.length, faq: doc.faq.length };
}

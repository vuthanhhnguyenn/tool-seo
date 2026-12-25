export const WRITING_STEPS = ["Duyệt dàn ý", "Viết bài", "Đọc và xuất"] as const;

export type StepState = "done" | "active" | "todo";
/** "main": write the article, then read it. "outline": edit and approve the outline. */
export type View = "main" | "outline";

/** A person approves the outline, the AI writes, then a person reads and approves. */
export function articleSteps({ hasDraft, writing, approved }: { hasDraft: boolean; writing: boolean; approved: boolean }): StepState[] {
  if (writing) return ["done", "active", "todo"];
  if (!hasDraft) return ["active", "todo", "todo"];
  return ["done", "done", approved ? "done" : "active"];
}

/** Words, sections and FAQ items of a draft document, for the status line of the header. Words are counted like the onpage check: table pipes and dashes are not words. */
export function draftStats(doc: { draft: { intro: string; sections: { text: string }[] }; faq: unknown[] } | null | undefined) {
  if (!doc) return null;
  const { intro, sections } = doc.draft;
  const words = [intro, ...sections.map((s) => s.text)].reduce((n, t) => n + t.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length, 0);
  return { words, sections: sections.length, faq: doc.faq.length };
}

export type WriteProgress = { label: string; percent: number };

/** Header progress from a writer "status" event: cluster N of M while writing, full bar once only checks and the edit pass remain. */
export function writeProgress(status: { message?: string; cluster?: number; clusters?: number }): WriteProgress | null {
  const { message = "", cluster, clusters } = status;
  if (cluster && clusters) return { label: message || `Đang viết cụm ${cluster}/${clusters}`, percent: Math.round(((cluster - 1) / clusters) * 100) };
  if (message.startsWith("Đang chấm") || message.startsWith("AI đang biên tập")) return { label: message, percent: 100 };
  return null;
}

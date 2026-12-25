// The one-button run as the page shows it: outline, writing, checks.
import { applyEvent, type StreamState } from "./draft-stream";

export const WRITE_PHASES = ["Lập dàn ý", "Viết bài", "Kiểm tra và sửa lỗi"] as const;

export type PlannedSection = { heading: string; level: number };
export type WriteRun = {
  phase: 0 | 1 | 2;
  message: string;
  title: string;
  sections: PlannedSection[];
  parts: StreamState;
};

export const newRun = (hasOutline: boolean): WriteRun =>
  ({ phase: hasOutline ? 1 : 0, message: hasOutline ? "Đang chuẩn bị viết…" : "Đang bắt đầu…", title: "", sections: [], parts: {} });

type Data = { message?: string; index?: number; text?: string; complete?: boolean; title?: string; sections?: PlannedSection[] };

/** Applies one event of POST /writing/articles/:id/write. */
export function applyRunEvent(run: WriteRun, name: string, data: unknown): WriteRun {
  const p = (data ?? {}) as Data;
  if (name === "outline") return { ...run, phase: 1, title: p.title ?? "", sections: p.sections ?? [] };
  if (name === "section_start" || name === "delta" || name === "section_end") {
    return { ...run, parts: applyEvent(run.parts, { name, index: p.index, text: p.text, complete: p.complete }) };
  }
  if (name !== "status" || !p.message) return run;
  // The outline is scored too: only a check after the writing began is the last phase.
  const checking = run.phase === 1 && p.message.startsWith("Đang chấm");
  return { ...run, message: p.message, phase: checking ? 2 : run.phase };
}

/** 0 to 100. The outline is about a quarter of the time, the checks the last tenth. */
export function runPercent(run: WriteRun): number | undefined {
  if (run.phase === 0) return undefined;
  if (run.phase === 2) return 92;
  const total = run.sections.length + 1;
  const done = Object.values(run.parts).filter((part) => part.state !== "writing").length;
  return Math.round(25 + (Math.min(done, total) / total) * 65);
}

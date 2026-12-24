// Parallel writing stream: one live part per index, and the merge of user edits over the AI save (spec §6.4).
import type { DraftDoc, FindingDto, RuleReportDto, Skip } from "@seo/shared";

export const INTRO = -1;

export type LivePart = { text: string; state: "writing" | "done" | "incomplete" };
/** Section index → live part; -1 is the sapo. */
export type StreamState = Record<number, LivePart>;

/** One SSE event of draft/generate or draft/sections/:index/regenerate. */
export type StreamEvent = { name: string; index?: number; text?: string; complete?: boolean };

/** Applies section_start / delta / section_end, which may interleave between sections. */
export function applyEvent(state: StreamState, event: StreamEvent): StreamState {
  const index = event.index ?? INTRO;
  const part = state[index];
  if (event.name === "section_start") return { ...state, [index]: { text: "", state: "writing" } };
  if (event.name === "delta") return { ...state, [index]: { text: (part?.text ?? "") + (event.text ?? ""), state: "writing" } };
  if (event.name === "section_end") return { ...state, [index]: { text: part?.text ?? "", state: event.complete === false ? "incomplete" : "done" } };
  return state;
}

/** The AI just saved: put the parts the user edited while it wrote over that save, keep the rest. */
export function mergeUserEdits(saved: DraftDoc, edited: Record<number, string>): DraftDoc {
  let draft = saved.draft;
  for (const [key, text] of Object.entries(edited)) {
    const index = Number(key);
    draft = index === INTRO ? { ...draft, intro: text } : { ...draft, sections: draft.sections.map((s, i) => (i === index ? { ...s, text } : s)) };
  }
  return { ...saved, draft, incomplete: saved.incomplete.filter((i) => !(i in edited) || !edited[i].trim()) };
}

export function sameSkip(finding: FindingDto, skip: Skip, findings: FindingDto[] = [finding]) {
  if (skip.ruleId !== finding.ruleId || (skip.quote ?? "") !== (finding.quote ?? "")) return false;
  const a = finding.target, b = skip.target;
  const matches = findings.filter(f => f.ruleId === finding.ruleId && (f.quote ?? "") === (finding.quote ?? ""));
  if (!b) return matches.length === 1;
  const exact = (t: FindingDto["target"]) => !!t && t.field === b.field && t.index === b.index &&
    t.start === b.start && t.end === b.end && t.fingerprint === b.fingerprint;
  if (matches.some(f => exact(f.target))) return exact(a);
  const contextMatches = matches.filter(({ target }) => target && target.field === b.field &&
    target.context.before === b.context.before && target.context.after === b.context.after);
  return contextMatches.length === 1 && contextMatches[0] === finding;
}
const passed = (finding: FindingDto, skips: Skip[], report: RuleReportDto | null) => skips.some((s) => sameSkip(finding, s, report?.findings));

/** Blocking findings still open: H and legacy B, minus the ones the user passed. */
export function openBlocking(report: RuleReportDto | null, skips: Skip[]): FindingDto[] {
  return (report?.findings ?? []).filter((f) => (f.level === "H" || f.level === "B") && !passed(f, skips, report));
}

/** A finding about the title or the meta: the user fixes those by hand (spec §6.6). */
const ofTitleOrMeta = (finding: FindingDto, draft: DraftDoc["draft"] | null) => {
  if (finding.ruleId === "OL-01" || finding.ruleId === "OL-03") return true;
  const quote = finding.quote?.trim();
  return Boolean(quote && draft && (draft.title.includes(quote) || draft.meta.includes(quote)));
};

/** N of "AI sửa lỗi chặn (N)": open H findings the AI may rewrite, without WR-24, title or meta. */
export function aiFixCount(report: RuleReportDto | null, skips: Skip[], draft: DraftDoc["draft"] | null): number {
  return (report?.findings ?? []).filter((f) => f.level === "H" && f.ruleId !== "WR-24" && !passed(f, skips, report) && !ofTitleOrMeta(f, draft)).length;
}

export const MISSING = /\[CẦN BỔ SUNG[^\]]*\]/g;

/** K of "còn K chỗ [CẦN BỔ SUNG] bạn tự điền". */
export function missingCount(doc: DraftDoc | null): number {
  if (!doc) return 0;
  return [doc.draft.intro, ...doc.draft.sections.map((s) => s.text)].reduce((n, text) => n + (text.match(MISSING)?.length ?? 0), 0);
}

/** Names of the parts nobody has written yet, in reading order. */
export function unwrittenParts(doc: DraftDoc | null): string[] {
  if (!doc) return [];
  const parts = [...doc.incomplete].sort((a, b) => a - b).map((i) => (i === INTRO ? "Mở bài" : (doc.draft.sections[i]?.heading ?? `Mục ${i + 1}`)));
  return doc.faq.some((item) => !item.answer.trim()) ? [...parts, "Câu hỏi thường gặp"] : parts;
}

/** The AI's whole-article polish notice: empty when it edited nothing (spec §6.4). */
export function refineNotice(applied: number): string {
  if (applied <= 0) return "";
  return `AI đã biên tập ${applied} chỗ (bỏ lặp ý, cắt dài dòng). Bấm "Lịch sử bản" để quay về bản trước khi biên tập.`;
}

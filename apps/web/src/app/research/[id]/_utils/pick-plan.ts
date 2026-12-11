// What a basket of picked words becomes: one article with a focus word and secondary words.
import { effective, IntentSchema, type Intent, type KeywordDto, type RunDetailDto } from "@seo/shared";
import { keywordRunId } from "@/lib/competitor-handoff";

export const MAX_SECONDARY = 30;

export type PickWarning = { kind: "many_clusters" | "many_intents" | "too_many_secondary" | "has_run"; message: string; runId?: number };
export type PickPlan = { usable: KeywordDto[]; dropped: KeywordDto[]; focusId: number | null; secondary: KeywordDto[]; warnings: PickWarning[] };
export type RunRef = { id: number; researchMode: string; focusKeyword: string };

/** Default focus: the head of a picked cluster, else the most searched word, else the first picked. */
function defaultFocus(detail: RunDetailDto, usable: KeywordDto[]): number | null {
  if (usable.length === 0) return null;
  const heads = new Set(detail.clusters.map((c) => effective(c.headKeywordId)));
  const head = usable.find((k) => heads.has(k.id));
  if (head) return head.id;
  const searched = usable.filter((k) => k.volume !== null).sort((a, b) => (b.volume ?? 0) - (a.volume ?? 0));
  return (searched[0] ?? usable[0]).id;
}

export function planPick(detail: RunDetailDto, pickedIds: number[], focusId: number | null, competitors: RunRef[]): PickPlan {
  const byId = new Map(detail.keywords.map((k) => [k.id, k]));
  const picked = pickedIds.flatMap((id) => byId.get(id) ?? []);
  const dropped = picked.filter((k) => effective(k.status) === "drop");
  const usable = picked.filter((k) => effective(k.status) !== "drop");
  const focus = focusId !== null && usable.some((k) => k.id === focusId) ? focusId : defaultFocus(detail, usable);
  const secondary = usable.filter((k) => k.id !== focus);

  const warnings: PickWarning[] = [];
  const clusterIds = new Set(usable.flatMap((k) => effective(k.clusterId) ?? []));
  if (clusterIds.size > 1) warnings.push({ kind: "many_clusters", message: `Các từ nằm ở ${clusterIds.size} cụm khác nhau, bài dễ lẫn ý.` });
  const intents = new Set(detail.clusters.filter((c) => clusterIds.has(c.id)).flatMap((c) => effective(c.intent) ?? []));
  if (intents.size > 1) warnings.push({ kind: "many_intents", message: "Các từ có ý định tìm kiếm khác nhau (kiến thức, so sánh, mua hàng)." });
  if (secondary.length > MAX_SECONDARY) warnings.push({ kind: "too_many_secondary", message: `Tối đa ${MAX_SECONDARY} từ phụ, đang có ${secondary.length}. Hãy gỡ bớt.` });
  const focusWord = usable.find((k) => k.id === focus);
  const existing = focusWord ? keywordRunId(competitors, focusWord.text) : undefined;
  if (existing) warnings.push({ kind: "has_run", message: "Từ chính này đã có lượt nghiên cứu đối thủ.", runId: existing });

  return { usable, dropped, focusId: focus, secondary, warnings };
}

export type WritingPrefill = { focus: string; secondary: string[]; groupId: number | null; intent: Intent | null };

/** Query string for the new-article form, so it opens with the picked words filled in. */
export function writingQuery(p: { focus: string; secondary: string[]; groupId: number; intent: Intent | null }): string {
  const q = new URLSearchParams();
  q.set("focus", p.focus);
  for (const s of p.secondary) q.append("secondary", s);
  q.set("groupId", String(p.groupId));
  if (p.intent) q.set("intent", p.intent);
  return `?${q.toString()}`;
}

/** Reads the query back; anything missing or broken comes out empty instead of failing. */
export function parseWritingQuery(params: URLSearchParams): WritingPrefill {
  const group = Number(params.get("groupId"));
  const intent = IntentSchema.safeParse(params.get("intent"));
  return {
    focus: params.get("focus")?.trim() ?? "",
    secondary: params.getAll("secondary").map((s) => s.trim()).filter(Boolean),
    groupId: Number.isInteger(group) && group > 0 ? group : null,
    intent: intent.success ? intent.data : null,
  };
}

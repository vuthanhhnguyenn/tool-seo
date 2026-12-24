import { AI_MODELS_HEADER, AiModelRefSchema, type AiModelRef, type AiRunModels } from "@seo/shared";
import { ownerIsWriting } from "./my-claude";

/** Each flow remembers its own choice while the browser tab is open. "review" is the step where several AIs score together. */
export type ModelFlow = "writing" | "research" | "competitors" | "review";

export const AI_MODEL_EVENT = "seo:ai-model-change";
const storageKey = (flow: ModelFlow) => (flow === "review" ? "seo.review.aiModels" : `seo.${flow}.aiModel`);
const Refs = AiModelRefSchema.array().max(8);

export function readAiModels(flow: ModelFlow): AiModelRef[] {
  if (typeof window === "undefined") return [];
  try {
    const stored: unknown = JSON.parse(window.sessionStorage.getItem(storageKey(flow)) ?? "[]");
    return Refs.safeParse(Array.isArray(stored) ? stored : [stored]).data ?? [];
  } catch {
    return [];
  }
}

export function writeAiModels(flow: ModelFlow, refs: AiModelRef[]): void {
  if (typeof window === "undefined") return;
  try {
    if (refs.length > 0) window.sessionStorage.setItem(storageKey(flow), JSON.stringify(flow === "review" ? refs : refs[0]));
    else window.sessionStorage.removeItem(storageKey(flow));
    window.dispatchEvent(new CustomEvent(AI_MODEL_EVENT));
  } catch {
    // Storage can be off in a restricted browser: the default model is used.
  }
}

/** Sends the models picked for the flow a BE path belongs to, so no caller has to pass them along. */
export function aiModelHeaders(path: string): Record<string, string> {
  const flow = (["writing", "research", "competitors"] as const).find((name) => path.startsWith(`${name}/`));
  if (!flow || (flow === "writing" && ownerIsWriting())) return {};
  const models = readAiModels(flow);
  const reviewModels = flow === "competitors" ? readAiModels("review") : [];
  if (models.length === 0 && reviewModels.length === 0) return {};
  const picked: AiRunModels = {
    ...(models.length > 0 && { models }),
    ...(reviewModels.length > 0 && { reviewModels }),
  };
  return { [AI_MODELS_HEADER]: encodeURIComponent(JSON.stringify(picked)) };
}

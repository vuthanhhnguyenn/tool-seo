import { MAX_INTENTS, type ArticleCreate, type Intent } from "@seo/shared";
import { isHttpUrl, parseArticleCreate, type PageType } from "./article-contract";

const normalizeTopicPart = (value: string) =>
  value.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();

/** Stable identity for a topic; numbers and intent remain part of the key. */
export function topicKey(head: string, intent: string): string {
  return JSON.stringify([normalizeTopicPart(head), normalizeTopicPart(intent)]);
}

export type ArticleForm = Omit<ArticleCreate, "groupId" | "intent" | "intents" | "sourceUrl"> & {
  groupId: number | null;
  intents: Intent[];
  sourceUrl: string | null;
};

export type PreparedArticle =
  | { ok: true; data: ArticleCreate }
  | { ok: false; field: keyof ArticleForm; message: string };

const FORM_FIELDS: (keyof ArticleForm)[] = [
  "focusKeyword",
  "secondaryKeywords",
  "questions",
  "groupId",
  "intents",
  "intentLayout",
  "pageType",
  "sourceUrl",
  "researchMode",
  "notes",
  "facts",
  "competitorRunId",
  "style",
];

function failure(field: keyof ArticleForm, message: string): PreparedArticle {
  return { ok: false, field, message };
}

/** The product group is optional. `groupIds` is missing while the groups are still loading: the chosen one is then trusted. */
export function prepareArticle(form: ArticleForm, groupIds?: readonly number[]): PreparedArticle {
  if (form.intents.length < 1 || form.intents.length > MAX_INTENTS || new Set(form.intents).size !== form.intents.length) {
    return failure("intents", `Hãy chọn từ 1 đến ${MAX_INTENTS} ý định khác nhau.`);
  }

  const usesGroup = !form.researchMode && form.pageType !== "rewrite" && form.groupId !== null
    && (groupIds?.includes(form.groupId) ?? true);
  if (form.pageType === "rewrite" && !isHttpUrl(form.sourceUrl ?? "")) {
    return failure("sourceUrl", "Cần nhập link http/https hợp lệ của bài cần viết lại.");
  }

  const parsed = parseArticleCreate(
    {
      ...form,
      groupId: usesGroup ? form.groupId : 0,
      intent: form.intents[0],
      intents: form.intents,
      sourceUrl: form.pageType === "rewrite" ? form.sourceUrl?.trim() ?? null : null,
      facts: form.researchMode ? "" : form.facts,
    },
    form.researchMode,
  );

  if (parsed.success) return { ok: true, data: parsed.data };

  const issue = "issues" in parsed.error && Array.isArray(parsed.error.issues)
    ? parsed.error.issues[0] : undefined;
  const rawField = issue?.path[0] === "intent" ? "intents" : issue?.path[0];
  const field = FORM_FIELDS.includes(rawField as keyof ArticleForm) ? rawField as keyof ArticleForm : "focusKeyword";
  const messages: Partial<Record<keyof ArticleForm, string>> = {
    focusKeyword: "Nhập từ khóa chính.",
    secondaryKeywords: "Tối đa 30 từ khóa phụ.",
    questions: "Tối đa 10 câu hỏi.",
    groupId: "Hãy chọn một nhóm sản phẩm còn tồn tại.",
    intents: `Hãy chọn từ 1 đến ${MAX_INTENTS} ý định khác nhau.`,
    facts: "Thông tin của Hupuna không được vượt quá 2.000 ký tự.",
    style: "Chọn độ dài từ 500 đến 3.000 từ. Bạn có thể chọn từ 1 đến 8 mục H2 hoặc để AI quyết định.",
  };
  return failure(field, messages[field] ?? issue?.message ?? parsed.error.message);
}

export function canApplyPreview(
  sent: number,
  latest: number,
  source: string,
  current: string,
  type: PageType,
): boolean {
  return sent === latest && type === "rewrite" && source.trim() === current.trim();
}

/** Late defaults must respect edits, including fields the user cleared. */
export function fillUntouched<T extends object>(current: T, incoming: Partial<T>, dirty: ReadonlySet<keyof T>): T {
  const next = { ...current };
  for (const key of Object.keys(incoming) as (keyof T)[]) {
    const value = incoming[key];
    if (!dirty.has(key) && value !== undefined) next[key] = value;
  }
  return next;
}

export function canApplyAutofill<T>(sent: number, latest: number, topic: T, currentTopic: T): boolean {
  return sent === latest && topic === currentTopic;
}

export function trackWait(startedAt: number, report: (seconds: number) => void): () => void {
  const update = () => report(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  update();
  const timer = setInterval(update, 1000);
  return () => clearInterval(timer);
}

/** Where a new article opens; `typed` tells it that the keyword was put right, so the page can say so. */
export function articlePath(id: number, writeNow: boolean, typed: string, keyword: string): string {
  const clean = typed.trim().replace(/\s+/g, " ");
  const query = new URLSearchParams({ from: "new", autostart: writeNow ? "draft" : "outline", ...(clean !== keyword ? { typed: clean } : {}) });
  return `/writing/${id}?${query}`;
}

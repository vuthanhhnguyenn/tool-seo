import { type ArticleCreate, type WritingStyle } from "@seo/shared";

export const MAX_TOPICS = 10;

/** One keyword per line; the same keyword twice is written once. */
export function readTopics(text: string): string[] {
  const seen = new Map<string, string>();
  for (const line of text.split("\n")) {
    const keyword = line.trim().replace(/\s+/g, " ");
    if (keyword && !seen.has(keyword.toLowerCase())) seen.set(keyword.toLowerCase(), keyword);
  }
  return [...seen.values()];
}

export const topicForm = (
  keyword: string,
  shared: { groupId: number; notes: string; style: WritingStyle },
): Pick<ArticleCreate, "focusKeyword" | "groupId" | "notes" | "style"> => ({ focusKeyword: keyword, ...shared });

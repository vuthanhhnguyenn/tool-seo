// Pure edits of the article's keyword set. Each returns a new set; the input is never changed.
import type { KeywordSet } from "@seo/shared";

/** Groups the user can remove from and add to on the outline tab. Main and secondary keywords come from the article form. */
export type KeywordGroup = keyof KeywordSet;

export const KEYWORD_GROUPS: { id: KeywordGroup; label: string; max: number }[] = [
  { id: "longTail", label: "Từ khóa dài", max: 15 },
  { id: "lsi", label: "LSI", max: 20 },
  { id: "semantic", label: "Ngữ nghĩa", max: 18 },
];

/** Lowercase, no diacritics: "Thùng Carton" and "thung carton" are the same keyword. */
export function deaccent(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .trim();
}

export function removeKeyword(set: KeywordSet, group: KeywordGroup, keyword: string): KeywordSet {
  return { ...set, [group]: set[group].filter((item) => item.keyword !== keyword) };
}

export function addKeyword(set: KeywordSet, group: KeywordGroup, keyword: string): KeywordSet {
  const text = keyword.trim();
  const key = deaccent(text);
  if (!key) return set;
  // One phrase belongs to one group: the planner gives each cluster to exactly one section.
  if (KEYWORD_GROUPS.some((g) => set[g.id].some((item) => deaccent(item.keyword) === key))) return set;
  if (set[group].length >= (KEYWORD_GROUPS.find((g) => g.id === group)?.max ?? 0)) return set;
  return { ...set, [group]: [...set[group], { keyword: text, source: "user", volume: null }] };
}

// What the keyword workspace shows: which words, in which order, and how sure each one is.
import { effective, type KeywordDto } from "@seo/shared";

/** A view is the whole list, one side list, the id of a cluster, or a place (`null` = not gathered yet). */
export type View = "all" | "review" | "drop" | "notes" | number | { location: string | null };
export type Chip = "quiet" | "unsure" | "ai";
export type Sort = { by: "text" | "volume"; down: boolean };

export const CHIPS: [Chip, string, string][] = [
  ["quiet", "Chưa có số", "Từ chưa thấy lượt tìm, vẫn có thể có khách"],
  ["unsure", "AI chưa chắc", "AI xếp vào cụm nhưng chưa chắc, nên xem lại"],
  ["ai", "Từ AI đề xuất", "Không đến từ gợi ý tìm kiếm"],
];

/** The grouping was not sure this word belongs where it is. */
export const unsure = (k: KeywordDto) => k.doubtful && effective(k.clusterId) !== null;

const matches: Record<Chip, (k: KeywordDto) => boolean> = {
  quiet: (k) => !k.volume,
  unsure,
  ai: (k) => k.source === "ai",
};

export function inView(k: KeywordDto, view: View): boolean {
  const status = effective(k.status);
  if (typeof view === "object") return status !== "drop" && effective(k.location) === view.location;
  if (view === "review") return status === "review";
  if (view === "drop") return status === "drop";
  if (view === "all") return status !== "drop";
  return effective(k.clusterId) === view && status !== "drop";
}

/** The stable key of a view, for the URL and for storing which item is active. */
export function viewToKey(v: View): string {
  if (typeof v === "object") return v.location === null ? "loc-pending" : `loc:${v.location}`;
  return String(v);
}

export function keyToView(s: string): View {
  if (s === "loc-pending") return { location: null };
  if (s.startsWith("loc:")) return { location: s.slice(4) };
  if (s === "all" || s === "review" || s === "drop" || s === "notes") return s;
  const id = Number(s);
  return Number.isInteger(id) ? id : "all";
}

export function visible(keywords: KeywordDto[], view: View, chips: Chip[], search: string, sort: Sort | null): KeywordDto[] {
  const wanted = search.trim().toLowerCase();
  const rows = keywords.filter((k) => inView(k, view) && chips.every((c) => matches[c](k)) && (!wanted || k.text.toLowerCase().includes(wanted)));
  if (!sort) return rows;
  const way = sort.down ? -1 : 1;
  return [...rows].sort((a, b) =>
    sort.by === "text"
      ? way * a.text.localeCompare(b.text, "vi")
      : // A word without a number goes below zero, so it is never read as a measured zero.
        way * ((a.volume ?? -1) - (b.volume ?? -1)),
  );
}

/** What the AI filter would do with a word; older runs only kept the verdict and its drop reason. */
export function lean(k: KeywordDto): "keep" | "drop" | null {
  if (k.suggestion) return k.suggestion;
  if (k.confidence === null) return null;
  return k.dropReason ? "drop" : "keep";
}

/** The edits that "follow the AI" makes: review words it has an opinion on. */
export function followAi(keywords: KeywordDto[]): { id: number; status: "keep" | "drop" }[] {
  return keywords.flatMap((k) => {
    const status = lean(k);
    return effective(k.status) === "review" && status ? [{ id: k.id, status }] : [];
  });
}

/** Words still wanted that sit in no cluster and that the user did not take out of one. */
export const looseWords = (keywords: KeywordDto[]) =>
  keywords.filter((k) => effective(k.status) !== "drop" && k.clusterId.edited === null && k.clusterId.ai === null).length;

/** The numbers on the stat tiles: words still wanted, words to review, clusters, words taken out. */
export function tileCounts(keywords: KeywordDto[], clusterCount: number) {
  const count = (view: View) => keywords.filter((k) => inView(k, view)).length;
  return { all: count("all"), review: count("review"), clusters: clusterCount, dropped: count("drop") };
}

/** How many of the given rows each filter tab would keep, for the count shown on the tab. */
export function chipCounts(rows: KeywordDto[]): Record<Chip, number> {
  const count = (chip: Chip) => rows.filter(matches[chip]).length;
  return { quiet: count("quiet"), unsure: count("unsure"), ai: count("ai") };
}

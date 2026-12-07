// What the keyword workspace shows: which words, in which order, and how sure each one is.
import { effective, isEdited, type KeywordDto, type RunDetailDto } from "@seo/shared";

/** A view is the whole list, one side list, the id of a cluster, or a place (`null` = not gathered yet). */
export type View = "all" | "review" | "drop" | "notes" | number | { location: string | null };
export type Chip = "quiet" | "guess" | "ai";
export type Sort = { by: "text" | "volume"; down: boolean };

export const CHIPS: [Chip, string, string][] = [
  ["quiet", "Lượt 0 / chưa có số", "Từ chưa thấy lượt tìm, vẫn có thể có khách"],
  ["guess", "AI đoán", "AI xếp vào cụm, chưa kiểm chứng trên Google"],
  ["ai", "Từ AI đề xuất", "Không đến từ gợi ý tìm kiếm hay Google Ads"],
];

export type Proof = "google" | "guess" | "waiting" | "failed" | "none";

/** How a word's place in its cluster is known. */
export function proof(k: KeywordDto): Proof {
  if (k.serpState === "done") return "google";
  if (k.serpState === "failed") return "failed";
  if (effective(k.clusterId) !== null) return "guess";
  return k.serpState === "pending" ? "waiting" : "none";
}

const matches: Record<Chip, (k: KeywordDto) => boolean> = {
  quiet: (k) => !k.volume,
  guess: (k) => proof(k) === "guess",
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

/** Edits that grouping the words again would overwrite. */
export function lostOnRecluster(d: Pick<RunDetailDto, "keywords" | "clusters">): number {
  const moved = d.keywords.filter((k) => isEdited(k.clusterId)).length;
  const changed = d.clusters.filter((c) => isEdited(c.name) || isEdited(c.intent) || isEdited(c.headKeywordId)).length;
  return moved + changed;
}

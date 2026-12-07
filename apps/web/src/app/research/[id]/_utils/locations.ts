// Places named in the keywords: how many words each place has, and how much is left to gather.
import { effective, type KeywordDto } from "@seo/shared";

export type LocationRow = { name: string; count: number };

export function locationRows(keywords: KeywordDto[]): { places: LocationRow[]; none: number; pending: number; gathered: boolean } {
  const counts = new Map<string, number>();
  let none = 0;
  let pending = 0;
  let gathered = false;
  for (const k of keywords) {
    if (effective(k.status) === "drop") continue;
    const place = effective(k.location);
    if (place === null) {
      pending++;
      continue;
    }
    gathered = true;
    if (place === "") none++;
    else counts.set(place, (counts.get(place) ?? 0) + 1);
  }
  const places = [...counts]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "vi"));
  return { places, none, pending, gathered };
}

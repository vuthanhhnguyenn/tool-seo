// Order and merging of clusters. Positions 5 to 20 come first: closest to paying off.
import { effective, type ClusterDto, type KeywordDto, type RunDetailDto } from "@seo/shared";

export type Tier = "chance" | "none" | "top";

export type ClusterRow = { cluster: ClusterDto; members: KeywordDto[]; volume: number | null; tier: Tier };

const ORDER: Tier[] = ["chance", "none", "top"];

const tierOf = (position: number | null): Tier => (position === null || position > 20 ? "none" : position < 5 ? "top" : "chance");

export function clusterRows({ clusters, keywords }: RunDetailDto): ClusterRow[] {
  return clusters
    .map((cluster) => {
      const head = effective(cluster.headKeywordId);
      const members = keywords
        .filter((k) => effective(k.clusterId) === cluster.id)
        .sort((a, b) => Number(b.id === head) - Number(a.id === head));
      const known = members.flatMap((k) => (k.volume === null ? [] : [k.volume]));
      return { cluster, members, volume: known.length ? known.reduce((a, b) => a + b, 0) : null, tier: tierOf(cluster.ownPosition) };
    })
    .filter((row) => row.members.length > 0)
    .sort(
      (a, b) =>
        ORDER.indexOf(a.tier) - ORDER.indexOf(b.tier) ||
        (b.volume ?? -1) - (a.volume ?? -1) ||
        (a.cluster.ownPosition ?? 99) - (b.cluster.ownPosition ?? 99),
    );
}

/** The cluster that stays: it carries the position shown, so the best ranked one wins. */
export function pickTarget(rows: ClusterRow[]): ClusterRow {
  return [...rows].sort((a, b) => (a.cluster.ownPosition ?? 99) - (b.cluster.ownPosition ?? 99) || b.members.length - a.members.length)[0];
}

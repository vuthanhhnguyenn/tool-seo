// Order of clusters: the most searched first, then the biggest.
import { effective, type ClusterDto, type KeywordDto, type RunDetailDto } from "@seo/shared";

/** `title` is the head keyword, what the article targets; `topic` is the name the AI gave. */
export type ClusterRow = { cluster: ClusterDto; members: KeywordDto[]; volume: number | null; title: string; topic: string };

export function clusterRows({ clusters, keywords }: RunDetailDto): ClusterRow[] {
  return clusters
    .map((cluster) => {
      const head = effective(cluster.headKeywordId);
      const members = keywords
        .filter((k) => effective(k.clusterId) === cluster.id)
        .sort((a, b) => Number(b.id === head) - Number(a.id === head));
      const known = members.flatMap((k) => (k.volume === null ? [] : [k.volume]));
      const topic = effective(cluster.name);
      const title = members.find((k) => k.id === head)?.text ?? topic;
      return { cluster, members, volume: known.length ? known.reduce((a, b) => a + b, 0) : null, title, topic };
    })
    .filter((row) => row.members.length > 0)
    .sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1) || b.members.length - a.members.length);
}

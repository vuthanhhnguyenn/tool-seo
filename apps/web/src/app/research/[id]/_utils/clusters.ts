// Order of clusters: searched seed keyword(s) first, then the most searched, then the biggest.
import { effective, type ClusterDto, type KeywordDto, type RunDetailDto } from "@seo/shared";

/** `title` is the head keyword, what the article targets; `topic` is the name the AI gave. */
export type ClusterRow = { cluster: ClusterDto; members: KeywordDto[]; volume: number | null; title: string; topic: string };

const norm = (value: string) => value.trim().toLowerCase().replace(/\s+/g, " ");

export function clusterRows({ run, clusters, keywords }: RunDetailDto): ClusterRow[] {
  const seedSet = new Set((run?.seeds ?? []).map(norm).filter(Boolean));
  const isSeedKeyword = (k: KeywordDto) => k.source === "seed" || seedSet.has(norm(k.text));

  return clusters
    .map((cluster) => {
      const head = effective(cluster.headKeywordId);
      const members = keywords
        .filter((k) => effective(k.clusterId) === cluster.id)
        .sort((a, b) => Number(b.id === head) - Number(a.id === head));
      const known = members.flatMap((k) => (k.volume === null ? [] : [k.volume]));
      const topic = effective(cluster.name);
      const headKeyword = members.find((k) => k.id === head);
      const title = headKeyword?.text ?? topic;
      const seedRank =
        (headKeyword && isSeedKeyword(headKeyword)) || seedSet.has(norm(title))
          ? 2
          : members.some(isSeedKeyword)
            ? 1
            : 0;
      return { cluster, members, volume: known.length ? known.reduce((a, b) => a + b, 0) : null, title, topic, seedRank };
    })
    .filter((row) => row.members.length > 0)
    .sort((a, b) => b.seedRank - a.seedRank || (b.volume ?? -1) - (a.volume ?? -1) || b.members.length - a.members.length)
    .map((r) => ({ cluster: r.cluster, members: r.members, volume: r.volume, title: r.title, topic: r.topic }));
}

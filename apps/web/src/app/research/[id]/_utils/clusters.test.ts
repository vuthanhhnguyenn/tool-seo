import type { ClusterDto, KeywordDto, RunDetailDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { clusterRows } from "./clusters";

const ed = <T>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });

const keyword = (id: number, cluster: number, volume: number | null = null): KeywordDto => ({
  id,
  text: `từ ${id}`,
  source: "ai",
  status: ed("keep" as const),
  groupId: ed(null),
  clusterId: ed<number | null>(cluster),
  location: ed<string | null>(null),
  dropReason: null,
  confidence: null,
  reason: null,
  volume,
  serpState: "done",
  seenIn: [],
  doubtful: false,
  suggestion: null,
});

const cluster = (id: number, ownPosition: number | null, head: number): ClusterDto => ({
  id,
  name: ed(`cụm ${id}`),
  headKeywordId: ed(head),
  intent: ed(null),
  reason: "",
  evidence: [],
  ownPosition,
  flagged: false,
  target: null,
});

const detail = (clusters: ClusterDto[], keywords: KeywordDto[]) => ({ clusters, keywords }) as RunDetailDto;

describe("clusterRows", () => {
  it("ranks by total search volume, unknown last, whatever the old position was, and hides empty clusters", () => {
    const rows = clusterRows(detail([cluster(1, 6, 1), cluster(2, null, 2), cluster(3, 2, 3), cluster(4, null, 9)], [keyword(1, 1, 10), keyword(2, 2, 500), keyword(3, 3)]));
    expect(rows.map((r) => [r.cluster.id, r.volume])).toEqual([
      [2, 500],
      [1, 10],
      [3, null],
    ]);
  });

  it("puts the bigger cluster first when neither has a search number", () => {
    const rows = clusterRows(detail([cluster(1, null, 1), cluster(2, null, 2)], [keyword(1, 1), keyword(2, 2), keyword(3, 2)]));
    expect(rows.map((r) => r.cluster.id)).toEqual([2, 1]);
  });

  it("titles a cluster with its head keyword, the AI topic kept apart", () => {
    const [row] = clusterRows(detail([cluster(1, null, 2)], [keyword(1, 1), keyword(2, 1)]));
    expect(row.title).toBe("từ 2");
    expect(row.topic).toBe("cụm 1");
  });

  it("falls back to the topic when the head keyword is gone", () => {
    const [row] = clusterRows(detail([cluster(1, null, 99)], [keyword(1, 1)]));
    expect(row.title).toBe("cụm 1");
  });

  it("lists the head keyword first", () => {
    const [row] = clusterRows(detail([cluster(1, null, 2)], [keyword(1, 1), keyword(2, 1)]));
    expect(row.members.map((k) => k.id)).toEqual([2, 1]);
    expect(row.volume).toBeNull();
  });

  it("always places the searched seed keyword cluster first even when smaller", () => {
    const bigger = [keyword(1, 1), keyword(2, 1), keyword(3, 1)];
    const seedKw: KeywordDto = { ...keyword(4, 2), text: "Hộp carton nắp gài", source: "seed" };
    const rows = clusterRows({
      run: { seeds: ["hộp carton nắp gài"] },
      clusters: [cluster(1, null, 1), cluster(2, null, 4)],
      keywords: [...bigger, seedKw],
    } as RunDetailDto);
    expect(rows.map((r) => r.cluster.id)).toEqual([2, 1]);
  });
});

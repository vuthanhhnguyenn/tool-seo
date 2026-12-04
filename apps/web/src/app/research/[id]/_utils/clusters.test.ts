import type { ClusterDto, KeywordDto, RunDetailDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { clusterRows, pickTarget } from "./clusters";

const ed = <T>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });

const keyword = (id: number, cluster: number, volume: number | null = null): KeywordDto => ({
  id,
  text: `từ ${id}`,
  source: "ai",
  status: ed("keep" as const),
  groupId: ed(null),
  clusterId: ed<number | null>(cluster),
  dropReason: null,
  confidence: null,
  reason: null,
  volume,
  serpState: "done",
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
});

const detail = (clusters: ClusterDto[], keywords: KeywordDto[]) => ({ clusters, keywords }) as RunDetailDto;

describe("clusterRows", () => {
  it("puts positions 5 to 20 first, then unranked, then the top 4", () => {
    const rows = clusterRows(
      detail([cluster(1, 2, 1), cluster(2, null, 2), cluster(3, 14, 3), cluster(4, 5, 4)], [keyword(1, 1), keyword(2, 2), keyword(3, 3), keyword(4, 4)]),
    );
    expect(rows.map((r) => [r.cluster.id, r.tier])).toEqual([
      [4, "chance"],
      [3, "chance"],
      [2, "none"],
      [1, "top"],
    ]);
  });

  it("ranks by search volume inside a tier and hides clusters left empty", () => {
    const rows = clusterRows(detail([cluster(1, 6, 1), cluster(2, 18, 2), cluster(3, null, 9)], [keyword(1, 1, 10), keyword(2, 2, 500)]));
    expect(rows.map((r) => [r.cluster.id, r.volume])).toEqual([
      [2, 500],
      [1, 10],
    ]);
  });

  it("lists the head keyword first", () => {
    const [row] = clusterRows(detail([cluster(1, null, 2)], [keyword(1, 1), keyword(2, 1)]));
    expect(row.members.map((k) => k.id)).toEqual([2, 1]);
    expect(row.volume).toBeNull();
  });
});

describe("pickTarget", () => {
  it("merges into the best ranked cluster, else the biggest", () => {
    const rows = clusterRows(
      detail([cluster(1, null, 1), cluster(2, 12, 3), cluster(3, 7, 4)], [keyword(1, 1), keyword(2, 1), keyword(3, 2), keyword(4, 3)]),
    );
    expect(pickTarget(rows).cluster.id).toBe(3);
    expect(pickTarget(rows.filter((r) => r.cluster.id === 1)).cluster.id).toBe(1);
  });
});

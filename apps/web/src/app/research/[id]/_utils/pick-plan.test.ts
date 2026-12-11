import type { ClusterDto, Intent, KeywordDto, RunDetailDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { parseWritingQuery, pickedIntents, planPick, writingQuery } from "./pick-plan";

const ed = <T>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });

const keyword = (id: number, cluster: number | null, over: Partial<KeywordDto> & { text?: string; volume?: number | null; drop?: boolean } = {}): KeywordDto => ({
  id,
  text: over.text ?? `từ ${id}`,
  source: "ai",
  status: ed((over.drop ? "drop" : "keep") as "keep" | "drop"),
  groupId: ed(null),
  clusterId: ed<number | null>(cluster),
  location: ed<string | null>(null),
  dropReason: null,
  confidence: null,
  reason: null,
  volume: over.volume ?? null,
  serpState: "done",
  seenIn: [],
  doubtful: false,
  suggestion: null,
});

const cluster = (id: number, head: number, intent: Intent | null): ClusterDto => ({
  id,
  name: ed(`cụm ${id}`),
  headKeywordId: ed(head),
  intent: ed(intent),
  reason: "",
  evidence: [],
  ownPosition: null,
  flagged: false,
  target: null,
});

const detail = (keywords: KeywordDto[], clusters: ClusterDto[]) => ({ run: { id: 1, groupId: 7 }, keywords, clusters }) as unknown as RunDetailDto;

describe("planPick", () => {
  const d = detail(
    [keyword(1, 10, { volume: 5 }), keyword(2, 10, { volume: 50 }), keyword(3, 20), keyword(4, 20, { drop: true })],
    [cluster(10, 1, "commercial"), cluster(20, 3, "informational")],
  );

  it("takes the head of a cluster when it is picked", () => {
    expect(planPick(d, [2, 1], null, []).focusId).toBe(1);
  });

  it("takes the most searched word when no head is picked", () => {
    expect(planPick(d, [2, 3], null, []).focusId).toBe(3);
    expect(planPick(detail([keyword(1, 10, { volume: 5 }), keyword(2, 10, { volume: 50 })], [cluster(10, 99, null)]), [1, 2], null, []).focusId).toBe(2);
  });

  it("takes the first picked word when none has a volume", () => {
    expect(planPick(detail([keyword(5, null), keyword(6, null)], []), [6, 5], null, []).focusId).toBe(6);
  });

  it("keeps a chosen focus, and falls back when it left the basket", () => {
    expect(planPick(d, [1, 2], 2, []).focusId).toBe(2);
    expect(planPick(d, [1, 3], 2, []).focusId).toBe(1);
  });

  it("keeps dropped words out of the article", () => {
    const plan = planPick(d, [1, 4], null, []);
    expect(plan.dropped.map((k) => k.id)).toEqual([4]);
    expect(plan.usable.map((k) => k.id)).toEqual([1]);
    expect(plan.secondary).toEqual([]);
  });

  it("has no focus when nothing usable is left", () => {
    expect(planPick(d, [4], null, []).focusId).toBeNull();
    expect(planPick(d, [], null, []).focusId).toBeNull();
  });

  it("warns about several clusters and several intents", () => {
    const kinds = planPick(d, [1, 3], null, []).warnings.map((w) => w.kind);
    expect(kinds).toContain("many_clusters");
    expect(kinds).toContain("many_intents");
    expect(planPick(d, [1, 2], null, []).warnings).toEqual([]);
  });

  it("blocks more than 30 secondary words", () => {
    const many = Array.from({ length: 32 }, (_, i) => keyword(i + 1, 10));
    const plan = planPick(detail(many, [cluster(10, 1, null)]), many.map((k) => k.id), null, []);
    expect(plan.secondary).toHaveLength(31);
    expect(plan.warnings.map((w) => w.kind)).toContain("too_many_secondary");
  });

  it("points at the competitor run that already exists for the focus word", () => {
    const plan = planPick(d, [1, 2], 1, [{ id: 42, researchMode: "keyword", focusKeyword: "từ 1" }]);
    expect(plan.warnings).toContainEqual(expect.objectContaining({ kind: "has_run", runId: 42 }));
  });
});

describe("writing query", () => {
  const sample = { focus: "hộp xé mở nhanh", secondary: ["a & b", "c=d", "e #f", "đóng gói – quà"], groupId: 7, intents: ["commercial"] as Intent[] };

  it("round-trips accents and special characters", () => {
    expect(parseWritingQuery(new URLSearchParams(writingQuery(sample)))).toEqual(sample);
  });

  it("round-trips 30 secondary words", () => {
    const big = { ...sample, secondary: Array.from({ length: 30 }, (_, i) => `từ phụ ${i}`) };
    expect(parseWritingQuery(new URLSearchParams(writingQuery(big)))).toEqual(big);
  });

  it("starts with a question mark", () => {
    expect(writingQuery(sample).startsWith("?")).toBe(true);
  });

  it("treats broken parameters as empty", () => {
    expect(parseWritingQuery(new URLSearchParams("groupId=abc&intent=lạ"))).toEqual({ focus: "", secondary: [], groupId: null, intents: [] });
  });

  it("round-trips several intents in order", () => {
    const two = { ...sample, intents: ["transactional", "commercial"] as Intent[] };
    expect(writingQuery(two)).toContain("intent=transactional&intent=commercial");
    expect(parseWritingQuery(new URLSearchParams(writingQuery(two)))).toEqual(two);
  });

  it("still reads an old link with one intent", () => {
    expect(parseWritingQuery(new URLSearchParams("focus=a&intent=commercial")).intents).toEqual(["commercial"]);
  });

  it("drops unknown and repeated intents and keeps at most three", () => {
    const q = "intent=commercial&intent=lạ&intent=commercial&intent=informational&intent=transactional&intent=navigational";
    expect(parseWritingQuery(new URLSearchParams(q)).intents).toEqual(["commercial", "informational", "transactional"]);
  });
});

describe("picked intents", () => {
  it("lists the intents of the picked words' clusters in the order given, without repeats, at most three", () => {
    const d = detail(
      [keyword(11, 1), keyword(12, 1), keyword(21, 2), keyword(31, 3), keyword(41, 4), keyword(51, 5)],
      [cluster(1, 11, "commercial"), cluster(2, 21, "transactional"), cluster(3, 31, null), cluster(4, 41, "informational"), cluster(5, 51, "navigational")],
    );
    expect(pickedIntents(d, [21, 11, 12, 31])).toEqual(["transactional", "commercial"]);
    expect(pickedIntents(d, [11, 21, 41, 51])).toEqual(["commercial", "transactional", "informational"]);
    expect(pickedIntents(d, [31])).toEqual([]);
  });
});

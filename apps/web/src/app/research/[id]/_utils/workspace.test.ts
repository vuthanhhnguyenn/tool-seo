import type { KeywordDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { chipCounts, followAi, inView, keyToView, lean, looseWords, tileCounts, unsure, viewToKey, visible, type View } from "./workspace";

const value = <T,>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });
const word = (id: number, text: string, extra: Partial<KeywordDto> = {}): KeywordDto => ({
  id,
  text,
  source: "suggest",
  status: value("keep" as const),
  groupId: value(null),
  clusterId: value(1),
  location: value<string | null>(null),
  dropReason: null,
  confidence: null,
  reason: null,
  volume: null,
  serpState: "none",
  seenIn: [],
  doubtful: false,
  suggestion: null,
  ...extra,
});

describe("keyword workspace", () => {
  const list = [word(1, "a", { volume: 10, serpState: "done" }), word(2, "b", { volume: 0 }), word(3, "c"), word(4, "d", { status: value("drop" as const) })];

  it("marks words the AI was not sure about, only while they sit in a cluster", () => {
    expect([word(1, "a", { doubtful: true }), word(2, "b"), word(3, "c", { doubtful: true, clusterId: value<number | null>(null) })].map(unsure)).toEqual([true, false, false]);
  });

  it("filters quiet words and sorts unknown volume below zero", () => {
    expect(visible(list, 1, ["quiet"], "", { by: "volume", down: true }).map((k) => k.id)).toEqual([2, 3]);
    expect(visible(list, "drop", [], "", null).map((k) => k.id)).toEqual([4]);
  });

  it("keeps only the words of the chosen location", () => {
    const places = [
      word(1, "a", { location: value("Hà Nội") }),
      word(2, "b", { location: value("Hà Nội") }),
      word(3, "c", { location: value("Bình Dương") }),
      word(4, "d", { location: value("Hà Nội"), status: value("drop" as const) }),
    ];
    expect(visible(places, { location: "Hà Nội" }, [], "", null).map((k) => k.id)).toEqual([1, 2]);
    expect(inView(places[3], { location: "Hà Nội" })).toBe(false);
  });

  it("tells words with no place from words not gathered yet", () => {
    const places = [
      word(1, "a", { location: value("Hà Nội") }),
      word(2, "b", { location: value("") }),
      word(3, "c", { location: value(null) }),
    ];
    expect(visible(places, { location: "" }, [], "", null).map((k) => k.id)).toEqual([2]);
    expect(visible(places, { location: null }, [], "", null).map((k) => k.id)).toEqual([3]);
  });

  it("round-trips every view through its key", () => {
    const views: View[] = ["all", 7, { location: "Hà Nội" }, { location: "" }, { location: null }];
    for (const v of views) expect(keyToView(viewToKey(v))).toEqual(v);
    expect(keyToView("all")).toBe("all");
    expect(keyToView("7")).toBe(7);
  });
});

describe("the AI's lean on words left to the user", () => {
  const review = (id: number, extra: Partial<KeywordDto>) => word(id, `w${id}`, { status: value("review" as const), ...extra });

  it("reads the stored lean, or the old verdict, or nothing", () => {
    expect(lean(review(1, { suggestion: "drop" }))).toBe("drop");
    expect(lean(review(2, { confidence: 0.6 }))).toBe("keep");
    expect(lean(review(3, { confidence: 0.4, dropReason: "khac_nganh" }))).toBe("drop");
    expect(lean(review(4, {}))).toBeNull();
  });

  it("follows the AI only for review words that have a lean", () => {
    const list = [review(1, { suggestion: "drop" }), review(2, {}), word(3, "c", { suggestion: "drop" }), review(4, { suggestion: "keep" })];
    expect(followAi(list)).toEqual([
      { id: 1, status: "drop" },
      { id: 4, status: "keep" },
    ]);
  });

  it("counts words that are not dropped and sit in no cluster", () => {
    const none = value<number | null>(null);
    const list = [word(1, "a", { clusterId: none }), word(2, "b"), word(3, "c", { clusterId: none, status: value("drop" as const) }), review(4, { clusterId: none })];
    expect(looseWords(list)).toBe(2);
  });
  it('counts the stat tiles and the filter tabs', () => {
    const rows = [word(1, 'a', { volume: 10 }), word(2, 'b', { volume: 0, source: 'ai' }), word(3, 'c', { status: value('review' as const), doubtful: true }), word(4, 'd', { status: value('drop' as const) })];
    expect(tileCounts(rows, 2)).toEqual({ all: 3, review: 1, clusters: 2, dropped: 1 });
    expect(chipCounts(rows)).toEqual({ quiet: 3, unsure: 1, ai: 1 });
  });
});

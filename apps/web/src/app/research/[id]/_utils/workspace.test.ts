import type { ClusterDto, KeywordDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { inView, keyToView, lostOnRecluster, proof, viewToKey, visible, type View } from "./workspace";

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
  ...extra,
});

describe("keyword workspace", () => {
  const list = [word(1, "a", { volume: 10, serpState: "done" }), word(2, "b", { volume: 0 }), word(3, "c"), word(4, "d", { status: value("drop" as const) })];

  it("tells checked words from guesses", () => {
    expect(list.map(proof).slice(0, 2)).toEqual(["google", "guess"]);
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

  it("counts the edits that grouping again would overwrite", () => {
    const moved = word(5, "e", { clusterId: { ai: 1, edited: 2, editedBy: "u", editedAt: "t" } });
    const renamed = { name: { ai: "x", edited: "y", editedBy: "u", editedAt: "t" }, intent: value(null), headKeywordId: value(1) } as unknown as ClusterDto;
    expect(lostOnRecluster({ keywords: [...list, moved], clusters: [renamed] })).toBe(2);
  });
});

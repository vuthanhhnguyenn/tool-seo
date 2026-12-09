import type { KeywordDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { locationRows } from "./locations";

const value = <T,>(ai: T) => ({ ai, edited: null, editedBy: null, editedAt: null });
const word = (id: number, location: string | null, extra: Partial<KeywordDto> = {}): KeywordDto => ({
  id,
  text: `từ ${id}`,
  source: "suggest",
  status: value("keep" as const),
  groupId: value(null),
  clusterId: value(1),
  location: value(location),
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

describe("location rows", () => {
  it("counts places most used first, ignoring dropped words", () => {
    const rows = locationRows([
      word(1, "Hà Nội"),
      word(2, "Bình Dương"),
      word(3, "Hà Nội"),
      word(4, "Hà Nội", { status: value("drop" as const) }),
      word(5, ""),
      word(6, null),
      word(7, "", { status: value("drop" as const) }),
      word(8, null, { status: value("drop" as const) }),
    ]);
    expect(rows.places).toEqual([
      { name: "Hà Nội", count: 2 },
      { name: "Bình Dương", count: 1 },
    ]);
    expect(rows.none).toBe(1);
    expect(rows.pending).toBe(1);
    expect(rows.gathered).toBe(true);
  });

  it("breaks a tie by name in Vietnamese order", () => {
    const rows = locationRows([word(1, "Hải Phòng"), word(2, "Bình Dương"), word(3, "Đà Nẵng")]);
    expect(rows.places.map((p) => p.name)).toEqual(["Bình Dương", "Đà Nẵng", "Hải Phòng"]);
  });

  it("is not gathered while every kept word waits", () => {
    const rows = locationRows([word(1, null), word(2, null), word(3, null, { status: value("drop" as const) })]);
    expect(rows).toEqual({ places: [], none: 0, pending: 2, gathered: false });
  });

  it("is gathered once the AI read some words, including finding no place", () => {
    expect(locationRows([word(1, "")]).gathered).toBe(true);
    expect(locationRows([word(1, ""), word(2, null)])).toEqual({ places: [], none: 1, pending: 1, gathered: true });
  });
});

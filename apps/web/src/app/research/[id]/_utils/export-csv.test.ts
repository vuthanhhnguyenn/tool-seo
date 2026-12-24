import type { ClusterDto, KeywordDto, RunDetailDto } from "@seo/shared";
import { describe, expect, it } from "vitest";
import { toCsv } from "./export-csv";

const ed = <T>(ai: T, edited: T | null = null) => ({ ai, edited, editedBy: null, editedAt: null });

const keyword = (id: number, text: string, over: Partial<KeywordDto> = {}): KeywordDto => ({
  id,
  text,
  source: "ai",
  status: ed("keep" as const),
  groupId: ed(null),
  clusterId: ed<number | null>(7),
  location: ed<string | null>(null),
  dropReason: null,
  confidence: null,
  reason: null,
  volume: null,
  serpState: "done",
  seenIn: [],
  doubtful: false,
  suggestion: null,
  ...over,
});

const cluster: ClusterDto = {
  id: 7,
  name: ed("Thùng carton", "Thùng carton ship hàng"),
  headKeywordId: ed(2),
  intent: ed("transactional" as const),
  reason: "",
  evidence: [],
  ownPosition: 9,
  flagged: false,
  target: null,
};

const detail = (keywords: KeywordDto[]): RunDetailDto => ({
  run: { id: 1, seeds: ["a"], groupId: 1, status: "done", budget: 0, auto: false, newProduct: false, notes: [], error: null, startedBy: "x", createdAt: "", progress: 100, progressLabel: null, log: [] },
  keywords,
  clusters: [cluster],
});

const lines = (csv: string) => csv.replace("﻿", "").split("\r\n");

describe("toCsv", () => {
  it("starts with a BOM so Excel reads Vietnamese", () => {
    expect(toCsv(detail([])).startsWith("﻿Cụm,")).toBe(true);
  });

  it("lists the head first, with the user's edits, and unclustered keywords last", () => {
    const rows = lines(
      toCsv(
        detail([
          keyword(1, "thùng carton nhỏ", { volume: 320 }),
          keyword(3, "bị loại", { clusterId: ed<number | null>(null), status: ed("drop" as const), dropReason: "khac_nganh", serpState: "none" }),
          keyword(2, "thùng carton"),
        ]),
      ),
    );
    expect(rows.slice(1)).toEqual([
      "Thùng carton ship hàng,thùng carton,Chính,Mua hàng (Transactional),Giữ,,AI đề xuất,",
      "Thùng carton ship hàng,thùng carton nhỏ,Phụ,Mua hàng (Transactional),Giữ,320,AI đề xuất,",
      ",bị loại,,,Loại,,AI đề xuất,Khác ngành",
    ]);
  });

  it("quotes separators and defuses spreadsheet formulas", () => {
    const row = lines(toCsv(detail([keyword(1, '=1+1, "x"', { clusterId: ed<number | null>(null) })])))[1];
    expect(row.startsWith(',"\'=1+1, ""x""",')).toBe(true);
  });
});

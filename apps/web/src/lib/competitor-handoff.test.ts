import { beforeEach, describe, expect, it, vi } from "vitest";

const { callBe } = vi.hoisted(() => ({ callBe: vi.fn() }));

vi.mock("./be-client", () => ({ callBe }));
vi.mock("./use-load", () => ({
  jsonBody: (method: string, body: unknown): RequestInit => ({
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }),
}));

import { keywordRunId, startFromKeyword, startFromKeywords } from "./competitor-handoff";

const body = (call: unknown[]) => JSON.parse((call[2] as RequestInit).body as string);

beforeEach(() => {
  callBe.mockReset();
});

describe("keywordRunId", () => {
  const run = (id: number, researchMode: string, focusKeyword: string) => ({ id, researchMode, focusKeyword });

  it("returns the run id when the text differs in diacritics or case", () => {
    const runs = [run(7, "keyword", "thung carton")];
    expect(keywordRunId(runs, "Thùng Carton")).toBe(7);
  });

  it("treats đ as d and collapses extra spaces", () => {
    const runs = [run(9, "keyword", "dai ly bang keo")];
    expect(keywordRunId(runs, "  Đại   lý băng keo ")).toBe(9);
  });

  it("ignores runs of the cluster or domain kind with the same words", () => {
    const runs = [run(3, "cluster", "thung carton"), run(4, "domain", "thung carton")];
    expect(keywordRunId(runs, "Thùng Carton")).toBeUndefined();
  });

  it("returns the first matching keyword run", () => {
    const runs = [run(11, "keyword", "Băng keo"), run(12, "keyword", "bang keo")];
    expect(keywordRunId(runs, "băng keo")).toBe(11);
  });
});

describe("startFromKeyword", () => {
  it("creates a keyword run then fetches its SERP pages and returns both ids", async () => {
    callBe.mockResolvedValueOnce({ id: 21 }).mockResolvedValueOnce({ jobId: "job-9" });

    await expect(startFromKeyword("thùng carton")).resolves.toEqual({ runId: 21, jobId: "job-9" });
    expect(callBe.mock.calls[0][1]).toBe("competitors/runs/direct");
    expect(body(callBe.mock.calls[0])).toEqual({ query: "thùng carton", mode: "keyword" });
    expect(callBe.mock.calls[1][1]).toBe("competitors/runs/21/serp");
    expect(body(callBe.mock.calls[1])).toEqual({});
  });
});

describe("startFromKeywords", () => {
  it("creates a keyword run with the secondary words, then fetches its SERP pages", async () => {
    callBe.mockResolvedValueOnce({ id: 9 }).mockResolvedValueOnce({ jobId: "job-1" });

    await expect(startFromKeywords("hộp xé mở nhanh", ["hộp carton xé mở"])).resolves.toEqual({ runId: 9, jobId: "job-1" });
    expect(callBe.mock.calls[0][1]).toBe("competitors/runs/direct");
    expect(body(callBe.mock.calls[0])).toEqual({ query: "hộp xé mở nhanh", mode: "keyword", secondaryKeywords: ["hộp carton xé mở"] });
    expect(callBe.mock.calls[1][1]).toBe("competitors/runs/9/serp");
  });
});

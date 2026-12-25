import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BeHttpError, callBe } from "@/lib/be-client";
import { findPastReading, planFromReading, readTopPages } from "./top-reading";

vi.mock("@/lib/be-client", async (original) => ({ ...(await original<typeof import("@/lib/be-client")>()), callBe: vi.fn() }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** Answers of the BE: each list gives its next item, and its last one again and again. */
function be(jobs: Record<string, unknown[]>, statuses: string[]) {
  vi.mocked(callBe).mockImplementation((async (_schema: unknown, path: string) => {
    if (path === "competitors/runs/direct") return { id: 7 };
    if (path.endsWith("/serp")) return { jobId: "a" };
    const take = <T,>(list: T[]) => (list.length > 1 ? list.shift()! : list[0]);
    if (path.endsWith("/workspace")) return { run: { status: take(statuses), error: "hết lượt" } };
    const answer = take(jobs[path.replace("jobs/", "")]);
    if (answer instanceof Error) throw answer;
    return answer;
  }) as never);
}
async function read(active = () => true) {
  const steps: string[] = [];
  const result = readTopPages("fefco", (step) => steps.push(step), active).then((runId) => ({ runId, steps }), (error: Error) => ({ error: error.message, steps }));
  await vi.advanceTimersByTimeAsync(60_000);
  return result;
}

it("follows the search, then the reading, through a lost connection", async () => {
  be({
    a: [{ state: "active", label: "Đang tìm" }, { state: "completed", result: { nextJobId: "a-selection" } }],
    "a-selection": [new BeHttpError(502, "mất kết nối"), { state: "active", label: "AI đang đọc" }, { state: "completed" }],
  }, ["crawling", "done"]);
  expect(await read()).toEqual({ runId: 7, steps: ["Đang tìm", "AI đang đọc"] });
});

it("says why it stopped when the reading fails", async () => {
  be({ a: [{ state: "failed", error: "Google không trả lời" }] }, ["failed"]);
  expect(await read()).toMatchObject({ error: expect.stringContaining("Google không trả lời") });
});

it("ends when the queue forgot the job", async () => {
  be({ a: [new BeHttpError(404, "không có")] }, ["done"]);
  expect(await read()).toMatchObject({ runId: 7 });
  be({ a: [new BeHttpError(404, "không có")] }, ["analyzing"]);
  expect(await read()).toMatchObject({ error: expect.stringContaining("Chưa đọc được") });
});

it("stops waiting when the page is left", async () => {
  be({ a: [{ state: "active" }] }, ["analyzing"]);
  expect(await read(() => false)).toMatchObject({ runId: null });
});

const NOW = Date.parse("2026-12-25T00:00:00Z");
const run = (id: number, more = {}) => ({ id, researchMode: "keyword", status: "done", focusKeyword: "Mã FEFCO", createdAt: "2026-12-20T00:00:00Z", ...more });
const past = (items: unknown[], readings: Record<number, unknown>) =>
  vi.mocked(callBe).mockImplementation((async (_schema: unknown, path: string) =>
    path.startsWith("competitors/runs?") ? { items } : readings[Number(path.split("/")[2])] ?? null) as never);

it("reuses the newest recent reading of exactly this keyword", async () => {
  past([run(9, { status: "failed" }), run(8), run(7)], { 8: { synthesis: {} }, 7: { synthesis: { updates: [] } } });
  expect(await findPastReading("mã fefco ", NOW)).toEqual({ runId: 7, readAt: "2026-12-20T00:00:00Z" });
  past([run(6, { focusKeyword: "mã fefco 0201" }), run(5, { createdAt: "2026-10-01T00:00:00Z" })], { 5: { synthesis: { updates: [] } }, 6: { synthesis: { updates: [] } } });
  expect(await findPastReading("mã fefco", NOW)).toBeNull();
});

it("takes keywords and length from the pages that were read, after the user's own", async () => {
  const keyword = (text: string, label = "nen_viet") => ({ keyword: { ai: text, edited: null }, decision: { ai: "pending", edited: null }, consensus: { label }, evidence: [] });
  vi.mocked(callBe).mockImplementation((async (_schema: unknown, path: string) => path.includes("candidates")
    ? { items: [keyword("thùng 0201"), keyword("mã fefco"), keyword("bài lạc đề", "loai")] }
    : { sources: [{ origin: "vn", points: ["a"], wordCount: 1830 }] }) as never);
  expect(await planFromReading(7, "mã fefco", ["của tôi"])).toEqual({ keyword: "mã fefco", words: 1800, secondary: ["của tôi", "thùng 0201"] });
});

it("spells the keyword the way the Vietnamese top pages do", async () => {
  const page = (origin: string) => ({ origin, title: "Phần mềm gộp Zalo", points: ["Phần mềm quản lý nhiều Zalo", "Chọn phần mềm theo quy mô"], wordCount: 1500 });
  vi.mocked(callBe).mockImplementation((async (_schema: unknown, path: string) => path.includes("candidates")
    ? { items: [] } : { sources: [page("vn"), page("vn")] }) as never);
  expect((await planFromReading(7, "Phần mền gộp zalo", [])).keyword).toBe("Phần mềm gộp zalo");
  // The mistyped keyword itself comes back as a candidate; without a better one the related keywords are used.
  const typed = { decision: { ai: "pending", edited: null }, keyword: { ai: "phần mền gộp zalo", edited: null }, evidence: [], consensus: null, metrics: null };
  vi.mocked(callBe).mockImplementation((async (_schema: unknown, path: string) => path.includes("candidates")
    ? { items: [typed] } : { sources: [page("vn"), page("vn")], relatedKeywords: ["phần mềm quản lý zalo", "phần mền gộp zalo"] }) as never);
  expect((await planFromReading(7, "Phần mền gộp zalo", [])).secondary).toEqual(["phần mềm quản lý zalo"]);
  vi.mocked(callBe).mockImplementation((async () => ({ items: [], sources: [page("foreign"), page("foreign")] })) as never);
  expect((await planFromReading(7, "Phần mền gộp zalo", [])).keyword).toBe("Phần mền gộp zalo");
});

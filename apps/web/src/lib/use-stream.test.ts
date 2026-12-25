import { afterEach, expect, it, vi } from "vitest";
import { isFollowing, postStream } from "./use-stream";

afterEach(() => { vi.unstubAllGlobals(); });

it("starts independent fixes immediately and ignores late events only for the cancelled one", async () => {
  const replies: Array<(response: Response) => void> = [];
  vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(resolve => replies.push(resolve))));
  const a = new AbortController(), b = new AbortController();
  const first = vi.fn(), second = vi.fn();
  const one = postStream("draft/fix", { quote: "A" }, a.signal, first);
  const two = postStream("draft/fix", { quote: "B" }, b.signal, second);
  expect(replies).toHaveLength(2);
  expect(a.signal.aborted).toBe(false);
  a.abort();
  replies[1](new Response('event: proposal\ndata: {"text":"B"}\n\n'));
  await two;
  expect(second).toHaveBeenCalledWith("proposal", { text: "B" });
  replies[0](new Response('event: proposal\ndata: {"text":"A"}\n\n'));
  await one;
  expect(first).not.toHaveBeenCalled();
});

const sse = (...events: string[]) => new Response(events.map((name) => `event: ${name}\ndata: {}\n\n`).join(""));

it("reads on from the last event when the connection drops, and says so when the job is gone", async () => {
  vi.useFakeTimers();
  const asked: string[] = [];
  const replies = [sse("status"), new TypeError("Load failed"), sse("status", "done")];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    asked.push(url);
    const reply = replies.shift()!;
    if (reply instanceof Error) throw reply;
    return reply;
  }));
  const seen: string[] = [];
  const run = postStream("a/1/outline/generate", {}, new AbortController().signal, (name) => seen.push(name), "a/1");
  expect(isFollowing("a/1")).toBe(true);
  await vi.advanceTimersByTimeAsync(10_000);
  await run;
  expect(seen).toEqual(["status", "status", "done"]);
  expect(asked).toEqual(["/api/be/a/1/outline/generate", "/api/be/a/1/run?start=1", "/api/be/a/1/run?start=1"]);
  expect(isFollowing("a/1")).toBe(false);

  const last = vi.fn();
  replies.push(sse("status"), new Response("{}", { status: 404 }));
  await postStream("a/1/outline/generate", {}, new AbortController().signal, last, "a/1");
  expect(last).toHaveBeenLastCalledWith("error", { message: expect.stringContaining("khởi động lại") });
  vi.useRealTimers();
});

it("drops a connection that went silent", async () => {
  vi.useFakeTimers();
  const silent = (signal: AbortSignal) => new Response(new ReadableStream({
    start(controller) { signal.addEventListener("abort", () => controller.error(new DOMException("cut", "AbortError"))); },
  }));
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => (calls++ === 0 ? silent(init.signal!) : sse("done"))));
  const seen = vi.fn();
  const run = postStream("a/2/draft/generate", {}, new AbortController().signal, seen, "a/2");
  await vi.advanceTimersByTimeAsync(20_000);
  await run;
  expect(seen.mock.calls).toEqual([["done", {}]]);
  vi.useRealTimers();
});

it("asks again when the connection only shows signs of life, so a lost end still arrives", async () => {
  vi.useFakeTimers();
  let ping: ReturnType<typeof setInterval>;
  const onlyPings = (signal: AbortSignal) => new Response(new ReadableStream({
    start(controller) {
      ping = setInterval(() => controller.enqueue(new TextEncoder().encode(": ping\n\n")), 5_000);
      signal.addEventListener("abort", () => { clearInterval(ping); controller.error(new DOMException("cut", "AbortError")); });
    },
  }));
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => (calls++ === 0 ? onlyPings(init.signal!) : sse("done"))));
  const seen = vi.fn();
  const run = postStream("a/3/outline/generate", {}, new AbortController().signal, seen, "a/3");
  await vi.advanceTimersByTimeAsync(30_000);
  expect(calls).toBe(1);
  await vi.advanceTimersByTimeAsync(30_000);
  await run;
  expect(seen).toHaveBeenCalledWith("done", {});
  vi.useRealTimers();
});

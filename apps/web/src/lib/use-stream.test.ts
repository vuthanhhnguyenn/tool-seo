import { afterEach, expect, it, vi } from "vitest";
import { postStream } from "./use-stream";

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

it("reports a run that ends without done, as when the server restarts", async () => {
  const seen = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async () => new Response('event: status\ndata: {"message":"AI đang lập dàn ý"}\n\n')));
  await postStream("outline/generate", {}, new AbortController().signal, seen);
  expect(seen).toHaveBeenLastCalledWith("error", { message: expect.stringContaining("khởi động lại") });

  seen.mockClear();
  vi.stubGlobal("fetch", vi.fn(async () => new Response('event: done\ndata: {}\n\n')));
  await postStream("outline/generate", {}, new AbortController().signal, seen);
  expect(seen.mock.calls).toEqual([["done", {}]]);
});

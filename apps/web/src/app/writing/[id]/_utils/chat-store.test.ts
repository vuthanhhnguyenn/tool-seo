import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadChat, saveChat } from "./chat-store";

describe("chat store", () => {
  const items = new Map<string, string>();
  beforeEach(() => {
    items.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
      removeItem: (k: string) => void items.delete(k),
    });
  });

  it("brings back finished turns and drops a question without an answer", () => {
    const done = [{ role: "user" as const, content: "a" }, { role: "assistant" as const, content: "b" }];
    saveChat("draft-1", [...done, { role: "user", content: "c" }]);
    expect(loadChat("draft-1")).toEqual(done);
    expect(loadChat("draft-2")).toEqual([]);
  });

  it("forgets a cleared conversation and survives broken storage", () => {
    saveChat("draft-1", [{ role: "assistant", content: "b" }]);
    saveChat("draft-1", []);
    expect(loadChat("draft-1")).toEqual([]);
    items.set("chat:draft-1", "{hỏng");
    expect(loadChat("draft-1")).toEqual([]);
  });
});

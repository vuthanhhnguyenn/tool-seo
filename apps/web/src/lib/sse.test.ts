import { describe, expect, it } from "vitest";
import { parseSse } from "./sse";

describe("parseSse", () => {
  it("parses two events in one chunk", () => {
    const chunk = 'event: status\ndata: {"message":"Đang tạo"}\n\nevent: delta\ndata: {"index":0,"text":"Xin chào"}\n\n';
    const res = parseSse(chunk);
    expect(res.events).toEqual([
      { name: "status", data: { message: "Đang tạo" } },
      { name: "delta", data: { index: 0, text: "Xin chào" } },
    ]);
    expect(res.rest).toBe("");
  });

  it("handles an event split across two chunks", () => {
    const first = parseSse('event: delta\ndata: {"index":0,');
    expect(first.events).toEqual([]);
    const second = parseSse(first.rest + '"text":"abc"}\n\n');
    expect(second.events).toEqual([{ name: "delta", data: { index: 0, text: "abc" } }]);
    expect(second.rest).toBe("");
  });

  it("joins multiple data lines with newline", () => {
    const chunk = 'event: status\ndata: {\ndata: "message": "ok"\ndata: }\n\n';
    const res = parseSse(chunk);
    expect(res.events).toEqual([{ name: "status", data: { message: "ok" } }]);
    expect(res.rest).toBe("");
  });

  it("handles CRLF line endings", () => {
    const chunk = 'event: done\r\ndata: {"ok":true}\r\n\r\n';
    const res = parseSse(chunk);
    expect(res.events).toEqual([{ name: "done", data: { ok: true } }]);
    expect(res.rest).toBe("");
  });
});

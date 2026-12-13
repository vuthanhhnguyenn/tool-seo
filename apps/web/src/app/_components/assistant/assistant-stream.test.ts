import { expect, it } from "vitest";
import { readSse } from "@/lib/sse";
import { assistantEvent, type AssistantEvent } from "./assistant-stream";

async function collect(chunks: Uint8Array[]) {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      chunks.forEach((chunk) => controller.enqueue(chunk));
      controller.close();
    },
  });
  const events: AssistantEvent[] = [];
  await readSse(body, ({ name, data }) => {
    const event = assistantEvent(name, data);
    if (event) events.push(event);
  });
  return events;
}

it("reads deltas and citation metadata across fragmented SSE chunks", async () => {
  const bytes = new TextEncoder().encode(
    'event: delta\r\ndata: {"text":"Đang"}\r\n\r\n' +
    'event: delta\ndata: {"text":" tra"}\n\n' +
    'event: done\ndata: {"sources":[{"title":"Nguồn","url":"https://example.com"},{"title":"Unsafe","url":"javascript:alert(1)"}],"usedWeb":true}',
  );
  expect(await collect(Array.from(bytes, (byte) => Uint8Array.of(byte)))).toEqual([
    { name: "delta", text: "Đang" },
    { name: "delta", text: " tra" },
    { name: "done", sources: [{ title: "Nguồn", url: "https://example.com" }], usedWeb: true },
  ]);
});

it("reports server errors and ignores invalid events", async () => {
  const bytes = new TextEncoder().encode('event: delta\ndata: {"text":42}\n\nevent: error\ndata: {"message":"Thử lại sau."}\n\n');
  expect(await collect([bytes])).toEqual([{ name: "error", message: "Thử lại sau." }]);
});

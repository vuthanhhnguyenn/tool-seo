export interface SseEvent {
  name: string;
  data: unknown;
}

/** Parses complete SSE events from a chunk buffer and returns any trailing incomplete fragment. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
  const normalized = buffer.replace(/\r\n/g, "\n");
  const blocks = normalized.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events: SseEvent[] = [];

  for (const block of blocks) {
    if (!block.trim()) continue;
    let name = "message";
    const dataLines: string[] = [];

    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        name = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trimStart());
      }
    }

    if (dataLines.length === 0) continue;
    const raw = dataLines.join("\n");
    let data: unknown = raw;
    try {
      data = JSON.parse(raw);
    } catch {
      // Keep raw string when payload is not JSON.
    }
    events.push({ name, data });
  }

  return { events, rest };
}

export async function readSse(body: ReadableStream<Uint8Array>, onEvent: (event: SseEvent) => void, onBytes?: () => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      onBytes?.();
      buffer += decoder.decode(value, { stream: true });
      const parsed = parseSse(buffer);
      buffer = parsed.rest;
      parsed.events.forEach(onEvent);
    }
    buffer += decoder.decode();
    if (buffer.trim()) parseSse(buffer + "\n\n").events.forEach(onEvent);
  } finally {
    reader.releaseLock();
  }
}

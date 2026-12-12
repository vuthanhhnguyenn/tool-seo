type Source = { title: string; url: string };

export type AssistantEvent =
  | { name: "delta"; text: string }
  | { name: "done"; sources: Source[]; usedWeb: boolean }
  | { name: "error"; message: string };

export function assistantEvent(name: string, data: unknown): AssistantEvent | null {
  if (!data || typeof data !== "object") return null;
  if (name === "delta" && "text" in data && typeof data.text === "string") return { name, text: data.text };
  if (name === "error" && "message" in data && typeof data.message === "string") return { name, message: data.message };
  if (name !== "done" || !("sources" in data) || !Array.isArray(data.sources) || !("usedWeb" in data) || typeof data.usedWeb !== "boolean") return null;
  const sources = data.sources.filter((source: unknown): source is Source =>
    Boolean(source && typeof source === "object" && "title" in source && typeof source.title === "string" &&
      "url" in source && typeof source.url === "string" && /^https?:\/\//i.test(source.url)),
  );
  return { name, sources, usedWeb: data.usedWeb };
}

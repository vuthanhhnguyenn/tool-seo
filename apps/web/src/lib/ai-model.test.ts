import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { aiModelHeaders, readAiModels, writeAiModels } from "./ai-model";

const claude = { providerId: "claude", model: "claude-sonnet-5-5" };
const gemini = { providerId: "gemini", model: "gemini-2.5-flash" };
const sent = (path: string): unknown => {
  const header = aiModelHeaders(path)["x-ai-models"];
  return header ? JSON.parse(decodeURIComponent(header)) : null;
};
let store: Map<string, string>;

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("window", {
    sessionStorage: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    },
    dispatchEvent: () => true,
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("aiModelHeaders", () => {
  it("sends nothing until a model is picked", () => {
    expect(aiModelHeaders("writing/articles/1/draft/fix")).toEqual({});
  });

  it("keeps the flows apart", () => {
    writeAiModels("writing", [claude]);
    expect(sent("writing/articles/1/draft/fix")).toEqual({ models: [claude] });
    expect(sent("research/runs")).toBeNull();
    expect(sent("writing-batches/preview")).toBeNull();
  });

  it("sends the comparing models beside the main one", () => {
    writeAiModels("competitors", [claude]);
    writeAiModels("review", [claude, gemini]);
    expect(sent("competitors/runs/1/reviews")).toEqual({ models: [claude], reviewModels: [claude, gemini] });
  });

  it("goes back to the default and ignores a broken value", () => {
    writeAiModels("research", [gemini]);
    writeAiModels("research", []);
    expect(readAiModels("research")).toEqual([]);
    store.set("seo.research.aiModel", "{hong");
    expect(aiModelHeaders("research/runs")).toEqual({});
  });
});

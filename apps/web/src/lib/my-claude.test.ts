import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { aiModelHeaders, writeAiModels } from "./ai-model";
import { myClaude, myClaudeHeaders, onPasswordNeeded, readyForAi, savedPassword, startsAi, type GateAnswer } from "./my-claude";

const storage = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
};
let forget = () => {};
const answerWith = (answer: GateAnswer) => {
  const ask = vi.fn(async () => {
    if (answer === "opened") savedPassword.set("mật khẩu");
    return answer;
  });
  forget = onPasswordNeeded(ask);
  return ask;
};

beforeEach(() => vi.stubGlobal("window", { localStorage: storage(), sessionStorage: storage(), dispatchEvent: () => true }));
afterEach(() => {
  forget();
  vi.unstubAllGlobals();
});

it("uses the owner's Claude by default, in every flow, once the password is there", () => {
  expect(myClaude.get()).toBe("opus");
  expect(myClaudeHeaders("writing/articles/1/draft/chat")).toEqual({});
  savedPassword.set("mật khẩu");
  for (const path of ["writing/articles/1/draft/chat", "research/runs", "competitors/runs/1/insights"])
    expect(myClaudeHeaders(path)).toEqual({ "x-claude-model": "opus", "x-admin-password": encodeURIComponent("mật khẩu") });
  for (const path of ["images/suggestions", "rules/manage/playground/chat"])
    expect(myClaudeHeaders(path), path).toHaveProperty("x-claude-model", "opus");
  // A photo is made by another service, and the old batches run on the shared key.
  for (const path of ["images/jobs", "rules/manage/rules", "writing-batches/preview"]) expect(myClaudeHeaders(path), path).toEqual({});
});

it("keeps another choice for its own flow only", () => {
  savedPassword.set("mật khẩu");
  writeAiModels("research", [{ providerId: "gemini", model: "m" }]);
  expect(aiModelHeaders("research/runs")).toEqual({});
  myClaude.set(null, "research");
  expect(myClaudeHeaders("research/runs")).toEqual({});
  expect(aiModelHeaders("research/runs")).not.toEqual({});
  expect(myClaude.get("writing")).toBe("opus");
});

it("asks for the password once before the AI starts, and not for reading or saving", async () => {
  const ask = answerWith("opened");
  expect(readyForAi("writing/articles", "GET")).toBeNull();
  expect(readyForAi("writing/articles/1/draft", "PUT")).toBeNull();
  await Promise.all([readyForAi("writing/articles/1/draft/chat", "POST"), readyForAi("research/runs", "POST")]);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(readyForAi("writing/articles/1/draft/chat", "POST")).toBeNull();
});

it("stops the call when the dialog is closed, and goes on with the shared AI when that is chosen", async () => {
  answerWith("cancelled");
  await expect(readyForAi("writing/articles/1/outline/generate", "POST")).rejects.toThrow("Phần viết bài đang chọn Claude của bạn");
  forget();
  answerWith("shared");
  await readyForAi("writing/articles/1/outline/generate", "POST");
  expect(myClaude.get()).toBeNull();
});

it("knows which calls make the AI work", () => {
  for (const path of ["writing/articles/series", "writing/articles/7/images", "research/runs/3/rerun", "competitors/runs/3/reference-outline/ai-edit", "competitors/runs/3/reviews", "competitors/runs/3/reading", "writing/articles/many", "writing/assistant/ask", "writing/articles/7/draft/drop-missing", "images/suggestions", "rules/manage/playground/stress-test"])
    expect(startsAi(path), path).toBe(true);
  for (const path of ["writing/articles", "writing/articles/presence", "writing/articles/7/run/stop", "competitors/runs/direct", "images/jobs", "rules/manage/rules"])
    expect(startsAi(path), path).toBe(false);
});

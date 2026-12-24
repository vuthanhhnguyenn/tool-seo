import { afterEach, expect, it, vi } from "vitest";
import { answersText, confirmProduct, onProductUnclear } from "./confirm-product";

const answer = { needsReview: true, aiFailed: false, name: "carton lạnh", meaning: "Bìa cứng", sells: "unknown", questions: [] };
const server = (body: unknown) => vi.stubGlobal("fetch", vi.fn(async () => Response.json(body)));

afterEach(() => vi.unstubAllGlobals());

it("writes at once when the product is clear, and asks when it is not", async () => {
  const ask = vi.fn(async () => false);
  const forget = onProductUnclear(ask);
  server({ ...answer, needsReview: false });
  expect(await confirmProduct("thùng carton", [])).toBe(true);
  expect(ask).not.toHaveBeenCalled();
  server(answer);
  expect(await confirmProduct("khay carton lạnh", [])).toBe(false);
  expect(ask).toHaveBeenCalledWith(answer);
  forget();
});

it("never writes about an unclear product when it cannot ask", async () => {
  server(answer);
  await expect(confirmProduct("khay carton lạnh", [])).rejects.toThrow("xác nhận");
});

it("keeps only the questions that were answered", () => {
  expect(answersText([{ question: "Làm từ gì?", answer: " Bìa cứng " }, { question: "Dày bao nhiêu?", answer: " " }])).toBe("- Làm từ gì? Bìa cứng");
});

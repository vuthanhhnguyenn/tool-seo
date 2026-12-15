import { expect, test } from "vitest";
import { appendFact, factLine, samePlaceholders, sentenceAround } from "./fill";

const quote = "[CẦN BỔ SUNG: giá]";
test("locates the sentence or structural line without splitting inside the placeholder", () => {
  expect(sentenceAround("A. Giá là " + quote + ". B.", quote)).toBe("Giá là " + quote + ".");
  expect(sentenceAround("Đầu.\n| Giá | " + quote + " |\nSau.", quote)).toBe("| Giá | " + quote + " |");
  expect(sentenceAround("- Giá: " + quote + ". B.", quote)).toBe("- Giá: " + quote + ". B.");
  expect(sentenceAround("Chưa có.", quote)).toBe(quote);
});
test("merges facts without duplicates or truncation", () => {
  expect(factLine("[CẦN BỔ SUNG: giá in túi]", " 15.000đ ")).toBe("- giá in túi: 15.000đ");
  expect(appendFact("- a: 1", "- a: 1")).toBe("- a: 1");
  expect(appendFact("x".repeat(1995), "- b: 2")).toBeNull();
  expect(samePlaceholders({0: quote, 1: "… " + quote, 2: "khác"}, quote, 0)).toEqual([1]);
});

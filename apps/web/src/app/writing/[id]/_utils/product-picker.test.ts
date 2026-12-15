import { expect, test } from "vitest";
import { MAX_PRODUCTS, formatPrice, nextProductIds, searchProducts } from "./product-picker";

test("removing, adding and resetting the product list", () => {
  expect(nextProductIds([1, 2, 3], { remove: 2 })).toEqual([1, 3]);
  expect(nextProductIds([1], { remove: 1 })).toEqual([]); // empty is a choice, not "auto"
  expect(nextProductIds([1, 2], { add: 3 })).toEqual([1, 2, 3]);
  expect(nextProductIds([1, 2], { add: 2 })).toEqual([1, 2]);
  expect(nextProductIds(Array.from({ length: MAX_PRODUCTS }, (_, i) => i + 1), { add: 99 })).toHaveLength(MAX_PRODUCTS);
  expect(nextProductIds([1, 2], { reset: true })).toBeNull();
});

test("a price shows with dots and đ, or says there is none", () => {
  expect(formatPrice("12000")).toBe("12.000đ");
  expect(formatPrice("1250000")).toBe("1.250.000đ");
  expect(formatPrice(null)).toBe("chưa có giá");
});

test("search ignores accents and case, skips products already used, and stops at a few results", () => {
  const all = [
    { id: 1, name: "Thùng carton 3 lớp" },
    { id: 2, name: "Băng keo trong" },
    { id: 3, name: "THUNG CARTON 5 LỚP" },
  ];
  expect(searchProducts(all, "thung carton", [1]).map((p) => p.id)).toEqual([3]);
  expect(searchProducts(all, "  ", [])).toEqual([]);
  expect(searchProducts(Array.from({ length: 30 }, (_, i) => ({ id: i + 10, name: "Hộp" })), "hop", [])).toHaveLength(8);
});

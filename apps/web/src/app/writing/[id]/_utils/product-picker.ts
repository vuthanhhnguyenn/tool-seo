import { deaccent } from "./keyword-set";

export const MAX_PRODUCTS = 20;
const MAX_RESULTS = 8;

type Action = { remove: number } | { add: number } | { reset: true };

/** The list to save after one click: null = the tool chooses again, [] = the user chose none. */
export function nextProductIds(currentIds: number[], action: Action): number[] | null {
  if ("reset" in action) return null;
  if ("remove" in action) return currentIds.filter((id) => id !== action.remove);
  if (currentIds.includes(action.add) || currentIds.length >= MAX_PRODUCTS) return currentIds;
  return [...currentIds, action.add];
}

export function formatPrice(price: string | null | undefined): string {
  const amount = Number(price);
  return amount > 0 ? `${new Intl.NumberFormat("vi-VN").format(amount)}đ` : "chưa có giá";
}

export function searchProducts<T extends { id: number; name: string }>(all: T[], query: string, usedIds: number[]): T[] {
  const wanted = deaccent(query.trim());
  if (!wanted) return [];
  return all
    .filter((product) => !usedIds.includes(product.id) && deaccent(product.name).includes(wanted))
    .slice(0, MAX_RESULTS);
}

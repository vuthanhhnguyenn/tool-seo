// Before an article is written: does the AI know what the product is, or must someone at Hupuna say so first?
import { z } from "zod";
import { callBe } from "./be-client";
import { jsonBody } from "./use-load";

export const SellsSchema = z.enum(["yes", "no", "unknown"]);
export const ProductNoteSchema = z.object({
  id: z.string(),
  name: z.string(),
  meaning: z.string(),
  sells: SellsSchema,
  details: z.string().default(""),
});
export type ProductNote = z.infer<typeof ProductNoteSchema>;

const UnderstandingSchema = z.object({
  needsReview: z.boolean(),
  aiFailed: z.boolean(),
  name: z.string(),
  meaning: z.string(),
  sells: SellsSchema,
  questions: z.array(z.object({ question: z.string(), why: z.string(), options: z.array(z.string()) })),
});
export type Understanding = z.infer<typeof UnderstandingSchema>;

let ask: ((understanding: Understanding) => Promise<boolean>) | null = null;

/** The dialog on the page registers itself here. */
export function onProductUnclear(open: (understanding: Understanding) => Promise<boolean>) {
  ask = open;
  return () => {
    if (ask === open) ask = null;
  };
}

/** The answers in words, kept with the product so that later articles read them too. */
export const answersText = (answers: { question: string; answer: string }[]) =>
  answers
    .filter(({ answer }) => answer.trim())
    .map(({ question, answer }) => `- ${question.trim()} ${answer.trim()}`)
    .join("\n");

export const saveProductNote = (note: Omit<ProductNote, "id">) =>
  callBe(ProductNoteSchema, "writing/knowledge/products", jsonBody("POST", note));

/** False: the person closed the dialog, so nothing may be written. */
export async function confirmProduct(keyword: string, secondary: string[]): Promise<boolean> {
  const understanding = await callBe(
    UnderstandingSchema,
    "writing/knowledge/understanding",
    jsonBody("POST", { keyword, secondary: secondary.slice(0, 50) }),
  );
  if (!understanding.needsReview) return true;
  if (!ask) throw new Error("AI chưa rõ sản phẩm này. Tải lại trang rồi thử lại để xác nhận.");
  return ask(understanding);
}

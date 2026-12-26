// The kinds of article and the product sheets, as /writing/templates answers them.
import { z } from "zod";

export const FrameSchema = z.object({
  id: z.string(),
  name: z.string(),
  pageType: z.enum(["blog", "product"]),
  example: z.string().nullable().transform((text) => text ?? ""),
  body: z.string(),
  builtIn: z.boolean(),
  edited: z.boolean(),
});
export type Frame = z.infer<typeof FrameSchema>;

const lines = z.array(z.string());
export const SheetPartsSchema = z.object({ aliases: lines, specs: lines, questions: lines, mistakes: lines });
export const SheetSchema = SheetPartsSchema.extend({ id: z.string(), name: z.string(), builtIn: z.boolean(), edited: z.boolean() });
export type Sheet = z.infer<typeof SheetSchema>;

export const TemplatesSchema = z.object({ frames: FrameSchema.array(), sheets: SheetSchema.array() });
export const SheetMatchSchema = z.object({ items: z.array(z.object({ id: z.string(), name: z.string() })) });

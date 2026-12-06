import { CreateRunSchema } from "@seo/shared";

/** The new run form as typed, turned into the body the API takes. */
export function readCreateRun(form: { seeds: string; groupId: number; auto: boolean; newProduct: boolean }) {
  return CreateRunSchema.safeParse({
    seeds: form.seeds.split("\n").filter((s) => s.trim()),
    groupId: form.groupId,
    auto: form.auto,
    newProduct: form.newProduct,
  });
}

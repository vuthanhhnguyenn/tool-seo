import { describe, expect, it } from "vitest";
import { CompanyInfoSchema } from "./catalog.schema";
import { CreateRunSchema } from "./keyword.schema";

describe("CreateRunSchema", () => {
  const run = (seeds: string[]) =>
    CreateRunSchema.safeParse({ seeds, groupId: 36 }).success;
  it("takes 1 to 5 seeds", () => {
    expect(run(["a"])).toBe(true);
    expect(run([])).toBe(false);
    expect(run(["a", "b", "c", "d", "e", "f"])).toBe(false);
  });
  it("rejects a blank seed", () => expect(run(["  "])).toBe(false));
  it("defaults newProduct to false and takes true", () => {
    const parse = (body: object) =>
      CreateRunSchema.parse({ seeds: ["a"], groupId: 36, ...body });
    expect(parse({}).newProduct).toBe(false);
    expect(parse({ newProduct: true }).newProduct).toBe(true);
  });
});

describe("CompanyInfoSchema", () => {
  it("trims lists, drops empty entries and defaults the brand", () => {
    expect(CompanyInfoSchema.parse({ competitors: [" A ", "", "  "] })).toEqual(
      {
        brand: "Hupuna",
        contact: "",
        deliveryAreas: [],
        competitors: ["A"],
      },
    );
  });
});

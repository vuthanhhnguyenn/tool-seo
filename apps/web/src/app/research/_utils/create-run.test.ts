import { describe, expect, it } from "vitest";
import { readCreateRun } from "./create-run";

describe("readCreateRun", () => {
  const form = (newProduct: boolean) => ({
    seeds: "hộp carton\n\nthùng carton chuyển nhà",
    groupId: 36,
    auto: false,
    newProduct,
  });

  it("turns one keyword per line into seeds and keeps the checkbox off", () => {
    const parsed = readCreateRun(form(false));
    expect(parsed.success && parsed.data.seeds).toEqual(["hộp carton", "thùng carton chuyển nhà"]);
    expect(parsed.success && parsed.data.newProduct).toBe(false);
  });

  it("sends the new product choice when it is ticked", () => {
    const parsed = readCreateRun(form(true));
    expect(parsed.success && parsed.data.newProduct).toBe(true);
  });

  it("refuses a form with no keyword", () => {
    expect(readCreateRun({ ...form(false), seeds: " \n " }).success).toBe(false);
  });
});

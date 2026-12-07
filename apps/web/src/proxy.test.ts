import { describe, expect, it } from "vitest";
import { config } from "./proxy";

describe("proxy matcher", () => {
  const pages = new RegExp(`^${config.matcher[0]}$`);

  it("guards app pages", () => {
    expect(pages.test("/research")).toBe(true);
    expect(pages.test("/research/5")).toBe(true);
    expect(pages.test("/")).toBe(true);
  });

  it("leaves the login page and files with an extension alone", () => {
    expect(pages.test("/login")).toBe(false);
    expect(pages.test("/favicon.ico")).toBe(false);
  });
});

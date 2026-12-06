import { describe, expect, it } from "vitest";
import { GET } from "./route";

describe("SSO placeholder", () => {
  it("returns the disabled response", async () => {
    const response = await GET();
    expect(response.status).toBe(501);
    expect(await response.json()).toEqual({ code: "SSO_DISABLED", message: "Chưa bật SSO" });
  });
});

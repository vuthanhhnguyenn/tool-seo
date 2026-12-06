import { afterEach, describe, expect, it, vi } from "vitest";
import { callBe } from "./be-client";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("callBe", () => {
  it("shows NestJS conflict details instead of only the HTTP status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            message: "Lượt đối thủ đang được phân tích",
            error: "Conflict",
            statusCode: 409,
          }),
          { status: 409, headers: { "content-type": "application/json" } },
        ),
      ),
    );

    await expect(
      callBe({ parse: (data: unknown) => data }, "competitors/runs/24/select", {
        method: "POST",
      }),
    ).rejects.toThrow("Lượt đối thủ đang được phân tích");
  });
});

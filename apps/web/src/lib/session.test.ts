import { describe, expect, it } from "vitest";
import { SESSION_TTL_SECONDS, signSession, verifySession } from "./session";

const S = "s".repeat(32);

describe("session", () => {
  it("round-trips", async () =>
    expect(await verifySession(await signSession("a@x.vn", S, 0), S, 1000)).toEqual({ email: "a@x.vn" }));

  it("rejects expired", async () =>
    expect(await verifySession(await signSession("a@x.vn", S, 0), S, (SESSION_TTL_SECONDS + 1) * 1000)).toBeNull());

  it("rejects tampered payload", async () => {
    const [, payload, sig] = (await signSession("a@x.vn", S, 0)).split(".");
    const forged = Buffer.from(JSON.stringify({ sub: "evil@x.vn", iat: 0, exp: 9e12, iss: "seo-tool" })).toString("base64url");
    expect(await verifySession(`${(await signSession("a@x.vn", S, 0)).split(".")[0]}.${forged}.${sig}`, S, 0)).toBeNull();
    expect(payload).toBeTruthy();
  });

  it("rejects wrong secret, garbage and undefined", async () => {
    const t = await signSession("a@x.vn", S, 0);
    expect(await verifySession(t, "o".repeat(32), 0)).toBeNull();
    expect(await verifySession("garbage", S, 0)).toBeNull();
    expect(await verifySession("a.!!!", S, 0)).toBeNull();
    expect(await verifySession(undefined, S, 0)).toBeNull();
  });

  it("refuses to sign or verify with a missing or short secret", async () => {
    await expect(signSession("a@x.vn", "short", 0)).rejects.toThrow(/AUTH_SECRET/);
    await expect(verifySession("a.b", "", 0)).rejects.toThrow(/AUTH_SECRET/);
  });
});

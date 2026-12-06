import { describe, expect, it } from "vitest";
import { signJwt, verifyJwt } from "./jwt";

const SECRET = "s".repeat(32);

describe("JWT HS256", () => {
  it("round-trips standard claims", async () => {
    const token = await signJwt({ sub: "a@x.vn", iat: 0, exp: 300, iss: "seo-tool" }, SECRET);
    expect(await verifyJwt(token, SECRET, 100)).toMatchObject({ sub: "a@x.vn", iat: 0, exp: 300, iss: "seo-tool" });
  });

  it("rejects invalid signatures, expiry, issuer, and algorithms", async () => {
    const token = await signJwt({ sub: "a@x.vn", iat: 0, exp: 300, iss: "seo-tool" }, SECRET);
    const [header, payload, signature] = token.split(".");
    const wrongHeader = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const wrongIssuer = await signJwt({ sub: "a@x.vn", iat: 0, exp: 300, iss: "wrong" }, SECRET);
    expect(await verifyJwt(`${payload}.${signature}`, SECRET, 100)).toBeNull();
    expect(await verifyJwt(token, "o".repeat(32), 100)).toBeNull();
    expect(await verifyJwt(token, SECRET, 301000)).toBeNull();
    expect(await verifyJwt(wrongIssuer, SECRET, 100)).toBeNull();
    expect(await verifyJwt(`${wrongHeader}.${payload}.${signature}`, SECRET, 100)).toBeNull();
    expect(header).toBeTruthy();
  });
});

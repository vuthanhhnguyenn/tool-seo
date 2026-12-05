const encoder = new TextEncoder();
const ISSUER = "seo-tool";

type JwtPayload = {
  sub: string;
  iat: number;
  exp: number;
  iss: string;
  [claim: string]: unknown;
};

function keyFor(secret: string): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("AUTH_SECRET must be at least 32 characters");
  return crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

const encode = (value: string) => Buffer.from(value).toString("base64url");

export async function signJwt(payload: JwtPayload, secret: string): Promise<string> {
  const key = await keyFor(secret);
  const header = encode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const body = encode(JSON.stringify(payload));
  const input = `${header}.${body}`;
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(input));
  return `${input}.${Buffer.from(signature).toString("base64url")}`;
}

export async function verifyJwt(token: string | undefined, secret: string, now = Date.now()): Promise<JwtPayload | null> {
  const key = await keyFor(secret);
  try {
    const parts = (token ?? "").split(".");
    if (parts.length !== 3) return null;
    const [headerPart, payloadPart, signaturePart] = parts;
    const header = JSON.parse(Buffer.from(headerPart, "base64url").toString()) as { alg?: string };
    if (header.alg !== "HS256") return null;
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      Buffer.from(signaturePart, "base64url"),
      encoder.encode(`${headerPart}.${payloadPart}`),
    );
    if (!valid) return null;
    const payload = JSON.parse(Buffer.from(payloadPart, "base64url").toString()) as JwtPayload;
    if (payload.iss !== ISSUER || typeof payload.sub !== "string" || typeof payload.iat !== "number" ||
      typeof payload.exp !== "number" || payload.exp <= Math.floor(now / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

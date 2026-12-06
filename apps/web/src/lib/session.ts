import { signJwt, verifyJwt } from "@seo/shared";

export const SESSION_COOKIE = "seo_session";
export const SESSION_TTL_SECONDS = 604800;

export async function signSession(email: string, secret: string, now = Date.now()): Promise<string> {
  const iat = Math.floor(now / 1000);
  return signJwt({ sub: email, iat, exp: iat + SESSION_TTL_SECONDS, iss: "seo-tool" }, secret);
}

export async function verifySession(
  token: string | undefined,
  secret: string,
  now = Date.now(),
): Promise<{ email: string } | null> {
  const data = await verifyJwt(token, secret, now);
  return data ? { email: data.sub } : null;
}

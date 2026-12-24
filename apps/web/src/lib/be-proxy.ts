import { AI_MODELS_HEADER, signJwt } from "@seo/shared";
import { flowOf } from "./my-claude";

// Server-only: attaches the BE secrets. Never import from a client component.
export type BeEnv = {
  BE_URL: string;
  BE_API_KEY: string;
  AUTH_ENABLED?: string;
  AUTH_SECRET?: string;
  CF_ACCESS_CLIENT_ID?: string;
  CF_ACCESS_CLIENT_SECRET?: string;
};

export type BeRequest = {
  method: string;
  path: string[];
  search: string;
  body?: ArrayBuffer;
  contentType?: string | null;
  userEmail: string;
  /** Typed by the admin or the owner of the Claude account; the BE checks it. */
  adminPassword?: string | null;
  /** The owner of the Claude account works with it: goes with the password, to the flows that can use it. */
  claudeModel?: string | null;
  /** Models the user picked for this run; the BE validates them. */
  aiModels?: string | null;
  /** Fires when the browser goes away, so a running stream is not left writing. */
  signal?: AbortSignal;
};

// Writing streams for minutes; synchronous AI edit calls may take 15-45s; everything else answers quickly.
export const timeoutFor = (path: string[]) => {
  if (path[0] === "writing") return 300_000;
  if (path[0] === "images" && path[1] === "suggestions") return 210_000;
  if (
    path.includes("ai-edit") ||
    path.includes("semantic-keywords") ||
    path.includes("enrich-volume") ||
    path.includes("playground")
  )
    return 60_000;
  // The answer stream; the page reconnects when it is cut.
  if (path[0] === "claude-cli" && path.at(-1) === "stream") return 300_000;
  if (path[0] === "ai-settings" || path[0] === "claude-cli") return 29_000;
  return 15_000;
};

/** Claude Code answers in one go, after up to a few minutes. */
const CLAUDE_TIMEOUT_MS = 300_000;

const unreachable = () => Response.json({ code: "BE_UNREACHABLE", message: "Không kết nối được BE" }, { status: 502 });

// A dead or restarted tunnel answers with a Cloudflare HTML page, not with our BE.
const isGatewayError = (response: Response) =>
  (response.status >= 520 || [502, 503, 504].includes(response.status)) &&
  !response.headers.get("content-type")?.includes("application/json");

export async function forwardToBe(input: BeRequest, env: BeEnv, fetchImpl: typeof fetch = fetch): Promise<Response> {
  if (input.path.some((segment) => segment === "." || segment === "..")) {
    return Response.json({ code: "BAD_PATH", message: "Đường dẫn không hợp lệ" }, { status: 400 });
  }

  const headers = new Headers({ "x-api-key": env.BE_API_KEY, "x-user-email": input.userEmail });
  if (env.AUTH_ENABLED === "true" && env.AUTH_SECRET) {
    const now = Math.floor(Date.now() / 1000);
    const jwt = await signJwt({ sub: input.userEmail, iat: now, exp: now + 300, iss: "seo-tool" }, env.AUTH_SECRET);
    headers.set("Authorization", `Bearer ${jwt}`);
  }
  if (input.adminPassword && ["ai-settings", "claude-cli"].includes(input.path[0])) headers.set("x-admin-password", input.adminPassword);
  if (input.claudeModel && input.adminPassword && flowOf(input.path.join("/"))) {
    headers.set("x-claude-model", input.claudeModel);
    headers.set("x-admin-password", input.adminPassword);
  }
  if (input.aiModels) headers.set(AI_MODELS_HEADER, input.aiModels);
  if (input.contentType) headers.set("content-type", input.contentType);
  if (env.CF_ACCESS_CLIENT_ID && env.CF_ACCESS_CLIENT_SECRET) {
    headers.set("CF-Access-Client-Id", env.CF_ACCESS_CLIENT_ID);
    headers.set("CF-Access-Client-Secret", env.CF_ACCESS_CLIENT_SECRET);
  }

  try {
    const url = `${env.BE_URL.replace(/\/+$/, "")}/${input.path.map(encodeURIComponent).join("/")}${input.search}`;
    const response = await fetchImpl(url, {
      method: input.method,
      headers,
      body: input.body,
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.any([AbortSignal.timeout(headers.has("x-claude-model") ? CLAUDE_TIMEOUT_MS : timeoutFor(input.path)), ...(input.signal ? [input.signal] : [])]),
    });
    if (isGatewayError(response)) return unreachable();

    const contentType = response.headers.get("content-type");
    if (contentType?.includes("text/event-stream")) {
      return new Response(response.body, { status: response.status, headers: { "content-type": contentType, "cache-control": "no-cache" } });
    }
    const isGeneratedImage = input.method === "GET" && response.ok &&
      input.path.length === 6 && input.path[0] === "writing" && input.path[1] === "articles" &&
      input.path[3] === "images" && input.path[4] === "generated" && /^[0-9a-f]{32}$/.test(input.path[5]);
    return new Response([204, 304].includes(response.status) ? null : response.body, {
      status: response.status,
      headers: {
        ...(contentType ? { "content-type": contentType } : {}),
        ...(isGeneratedImage ? { "cache-control": "private, max-age=3600, immutable" } : {}),
      },
    });
  } catch {
    return unreachable();
  }
}

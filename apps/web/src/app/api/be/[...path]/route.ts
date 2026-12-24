import { AI_MODELS_HEADER } from "@seo/shared";
import type { NextRequest } from "next/server";
import { currentUserEmail } from "@/lib/auth-config";
import { forwardToBe } from "@/lib/be-proxy";
import { getSession } from "@/lib/get-session";

/** Long enough for an article to be written while it streams. */
export const maxDuration = 300;

async function handle(request: NextRequest, context: RouteContext<"/api/be/[...path]">) {
  const userEmail = currentUserEmail(await getSession(), process.env);
  if (!userEmail) return Response.json({ code: "UNAUTHORIZED", message: "Bạn cần đăng nhập" }, { status: 401 });

  const { BE_URL, BE_API_KEY, AUTH_ENABLED, AUTH_SECRET, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET } = process.env;
  if (!BE_URL || !BE_API_KEY) {
    return Response.json({ code: "BE_NOT_CONFIGURED", message: "Thiếu BE_URL hoặc BE_API_KEY" }, { status: 500 });
  }

  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return forwardToBe(
    {
      method: request.method,
      path: (await context.params).path,
      search: request.nextUrl.search,
      body: hasBody ? await request.arrayBuffer() : undefined,
      contentType: request.headers.get("content-type"),
      userEmail,
      aiModels: request.headers.get(AI_MODELS_HEADER),
      adminPassword: request.headers.get("x-admin-password"),
      claudeModel: request.headers.get("x-claude-model"),
      signal: request.signal,
    },
    { BE_URL, BE_API_KEY, AUTH_ENABLED, AUTH_SECRET, CF_ACCESS_CLIENT_ID, CF_ACCESS_CLIENT_SECRET },
  );
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };

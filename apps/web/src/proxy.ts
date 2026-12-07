import { NextResponse, type NextRequest } from "next/server";
import { isAuthEnabled } from "@/lib/auth-config";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

export async function proxy(request: NextRequest) {
  if (!isAuthEnabled(process.env)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (await verifySession(token, process.env.AUTH_SECRET ?? "")) return NextResponse.next();

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ code: "UNAUTHORIZED", message: "Bạn cần đăng nhập" }, { status: 401 });
  }
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = {
  matcher: ["/((?!login|api/|_next/|.*\\..*).*)", "/api/((?!auth/).*)"],
};

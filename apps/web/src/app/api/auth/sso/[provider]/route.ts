import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({ code: "SSO_DISABLED", message: "Chưa bật SSO" }, { status: 501 });
}

export async function POST() {
  return NextResponse.json({ code: "SSO_DISABLED", message: "Chưa bật SSO" }, { status: 501 });
}

import { Suspense } from "react";
import { isAuthEnabled } from "@/lib/auth-config";
import { getSession } from "@/lib/get-session";
import { HomeDashboard } from "./_components/home-dashboard";

export const dynamic = "force-dynamic";
async function UserMenu() { if (!isAuthEnabled(process.env)) return null; const session = await getSession(); return <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm"><span>{session?.email}</span><button type="submit" className="btn">Đăng xuất</button></form>; }
export default function HomePage() { return <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-5 md:p-8"><header className="flex items-center justify-between gap-4"><div><h1 className="text-[22px] font-semibold">Tổng quan</h1><p className="mt-1 text-[15px] text-muted">Tổng hợp hoạt động nội dung và nghiên cứu.</p></div><Suspense><UserMenu /></Suspense></header><HomeDashboard /></main>; }

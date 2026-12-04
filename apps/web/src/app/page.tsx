import Link from "next/link";
import { Suspense } from "react";
import { isAuthEnabled } from "@/lib/auth-config";
import { getSession } from "@/lib/get-session";
import { DemoJob } from "./_components/demo-job";
import { HealthCard } from "./_components/health-card";

// AUTH_ENABLED is read per request, not frozen at build time.
export const dynamic = "force-dynamic";

async function UserMenu() {
  if (!isAuthEnabled(process.env)) return null;
  const session = await getSession();
  return (
    <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm">
      <span>{session?.email}</span>
      <button type="submit" className="rounded border px-3 py-1">
        Đăng xuất
      </button>
    </form>
  );
}

export default function HomePage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Tool SEO nội bộ</h1>
        <Suspense>
          <UserMenu />
        </Suspense>
      </header>
      <nav className="flex gap-4 underline">
        <Link href="/data">Dữ liệu</Link>
        <Link href="/research">Nghiên cứu từ khóa</Link>
        <Link href="/competitors">Nghiên cứu đối thủ</Link>
      </nav>
      <HealthCard />
      <DemoJob />
    </main>
  );
}

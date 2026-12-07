import Link from "next/link";
import { Suspense } from "react";
import { isAuthEnabled } from "@/lib/auth-config";
import { getSession } from "@/lib/get-session";

// AUTH_ENABLED is read per request, not frozen at build time.
export const dynamic = "force-dynamic";

async function UserMenu() {
  if (!isAuthEnabled(process.env)) return null;
  const session = await getSession();
  return (
    <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm">
      <span>{session?.email}</span>
      <button type="submit" className="btn">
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
      <p className="text-sm text-muted">Chọn một bước để bắt đầu:</p>
      <nav aria-label="Các bước chính" className="flex flex-col gap-3">
        <Link href="/writing" className="card font-semibold">Viết bài — tạo bài chuẩn SEO từ một từ khóa</Link>
        <Link href="/research" className="card font-semibold">Nghiên cứu từ khóa — từ vài từ gốc tới danh sách cụm nên viết</Link>
        <Link href="/competitors" className="card font-semibold">Nghiên cứu đối thủ — xem top Google và duyệt từ khóa đề xuất</Link>
        <Link href="/data" className="card font-semibold">Dữ liệu — đồng bộ website và thông tin công ty</Link>
      </nav>
    </main>
  );
}

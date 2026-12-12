import { Suspense } from "react";
import { isAuthEnabled } from "@/lib/auth-config";
import { getSession } from "@/lib/get-session";
import { Shell } from "./_components/ui";
import { HomeDashboard } from "./_components/home-dashboard";

export const dynamic = "force-dynamic";
async function UserMenu() { if (!isAuthEnabled(process.env)) return null; const session = await getSession(); return <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm"><span>{session?.email}</span><button type="submit" className="btn">Đăng xuất</button></form>; }
export default function HomePage() {
  return (
    <Shell
      title="Tổng quan"
      description="Theo dõi trạng thái bài viết và các lượt nghiên cứu từ khóa."
      actions={<Suspense><UserMenu /></Suspense>}
    >
      <HomeDashboard />
    </Shell>
  );
}

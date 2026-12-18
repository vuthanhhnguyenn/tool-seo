import { Suspense } from "react";
import { isAuthEnabled } from "@/lib/auth-config";
import { getSession } from "@/lib/get-session";
import { Shell } from "./_components/ui";
import { StudioHub } from "./_components/studio-hub";

export const dynamic = "force-dynamic";
async function UserMenu() { if (!isAuthEnabled(process.env)) return null; const session = await getSession(); return <form action="/api/auth/logout" method="post" className="flex items-center gap-3 text-sm"><span>{session?.email}</span><button type="submit" className="btn">Đăng xuất</button></form>; }
export default function HomePage() {
  return (
    <Shell
      title="Hupuna AI Studio"
      description="Trung tâm công cụ AI nội bộ phục vụ SEO, nội dung và hình ảnh."
      actions={<Suspense><UserMenu /></Suspense>}
    >
      <StudioHub />
    </Shell>
  );
}

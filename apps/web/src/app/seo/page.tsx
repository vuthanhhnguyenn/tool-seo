import { Shell } from "../_components/ui";
import { HomeDashboard } from "../_components/home-dashboard";

export const dynamic = "force-dynamic";

export default function SeoDashboardPage() {
  return (
    <Shell
      title="Tổng quan SEO"
      description="Theo dõi trạng thái bài viết, lượt nghiên cứu từ khóa và phân tích đối thủ."
    >
      <HomeDashboard />
    </Shell>
  );
}

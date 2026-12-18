import { Shell } from "../_components/ui";
import { PipelineList } from "./_components/pipeline-list";

export default function PipelinePage() {
  return (
    <Shell
      title="Quy trình SEO (A → Z)"
      description="Chạy trọn gói từ Nhập từ khóa gốc → Phân tích đối thủ → Viết bài SEO ngay trên một màn hình, không cần chuyển trang."
    >
      <PipelineList />
    </Shell>
  );
}

import { Shell } from "../_components/ui";
import { PipelineList } from "./_components/pipeline-list";

export default function PipelinePage() {
  return (
    <Shell
      title="Quy trình SEO"
      description="Đi từ từ khóa gốc, qua phân tích đối thủ, tới bài viết trên cùng một màn hình."
    >
      <PipelineList />
    </Shell>
  );
}

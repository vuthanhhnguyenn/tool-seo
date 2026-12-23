import { Shell } from "../_components/ui";
import { DataPanels } from "./_components/data-panels";

export default function DataPage() {
  return (
    <Shell title="Website & Dữ liệu" description="Đồng bộ bài viết, trang và sản phẩm từ website để tham khảo khi viết bài.">
      <DataPanels />
    </Shell>
  );
}

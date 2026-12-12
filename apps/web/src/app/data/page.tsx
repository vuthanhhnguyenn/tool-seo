import { Shell } from "../_components/ui";
import { DataPanels } from "./_components/data-panels";

export default function DataPage() {
  return (
    <Shell title="Website" description="Quản lý website và dữ liệu dùng cho nội dung.">
      <DataPanels />
    </Shell>
  );
}

import { Shell } from "../_components/ui";
import { AiSettings } from "./_components/ai-settings";

export default function AiSettingsPage() {
  return (
    <Shell title="Quản trị AI" description="Thêm API key và chọn model cho từng chức năng.">
      <AiSettings />
    </Shell>
  );
}

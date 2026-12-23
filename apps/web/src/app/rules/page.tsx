import { Shell } from "../_components/ui";
import { RulesDashboard } from "./_components/rules-dashboard";

export default function RulesPage() {
  return (
    <Shell title="Quản lý Rule" description="Quy tắc kiểm duyệt, từ cấm, kiểm thử và lịch sử thay đổi.">
      <RulesDashboard />
    </Shell>
  );
}

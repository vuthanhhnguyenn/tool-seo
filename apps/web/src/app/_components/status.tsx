import type { StatusTone } from "../_utils/status.util";

export function StatusBadge({ tone, label, running }: { tone: StatusTone; label: string; running?: boolean }) {
  return <span className={`status status-${tone}`} data-running={running || undefined}>{label}</span>;
}

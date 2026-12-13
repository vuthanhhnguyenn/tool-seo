// Four numbers at the top of the keyword screen; each one filters the table below.
import type { View } from "../_utils/workspace";

type Counts = { all: number; review: number; clusters: number; dropped: number };
type Props = { counts: Counts; unmapped: number; view: View; firstCluster: number | null; show: (view: View) => void; map: () => void; mapBusy?: boolean };

export function StatTiles({ counts, unmapped, view, firstCluster, show, map, mapBusy = false }: Props) {
  const tiles: { key: string; label: string; value: number; note: string; target: View | null; active: boolean }[] = [
    { key: "all", label: "Tất cả từ", value: counts.all, note: "Từ còn giữ trong lượt này", target: "all", active: view === "all" },
    { key: "review", label: "Cần xem", value: counts.review, note: "Chưa giữ hay loại", target: "review", active: view === "review" },
    { key: "clusters", label: "Cụm", value: counts.clusters, note: "Mở cụm đầu tiên", target: firstCluster, active: typeof view === "number" },
    { key: "drop", label: "Đã loại", value: counts.dropped, note: "Có thể khôi phục", target: "drop", active: view === "drop" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      {tiles.map((t) => (
        <button
          key={t.key}
          type="button"
          aria-pressed={t.active}
          disabled={t.target === null}
          onClick={() => t.target !== null && show(t.target)}
          className={`card flex flex-col items-start gap-0.5 text-left ${t.active ? "border-accent ring-1 ring-accent" : ""}`}
        >
          <span className="text-sm text-muted">{t.label}</span>
          <span className="text-2xl font-semibold tabular-nums">{t.value.toLocaleString("vi-VN")}</span>
          <span className="text-xs text-muted">{t.note}</span>
        </button>
      ))}
      <button type="button" className="card flex flex-col items-start gap-0.5 text-left" disabled={mapBusy || counts.clusters === 0} onClick={map}>
        <span className="text-sm text-muted">Chưa ghép trang</span>
        <span className="text-2xl font-semibold tabular-nums">{unmapped.toLocaleString("vi-VN")}</span>
        <span className="text-xs text-muted">Ghép trang bằng AI ({Math.ceil(counts.clusters / 20)} lượt)</span>
      </button>
    </div>
  );
}

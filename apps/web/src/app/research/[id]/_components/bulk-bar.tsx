"use client"; // opens a menu and runs the bulk actions chosen on the word table

import { button, field, primary } from "../../../_components/ui";

type Props = {
  picked: number;
  chosen: number;
  sending: boolean;
  done: boolean;
  clusters: { id: number; title: string }[];
  canSetHead: boolean;
  keep: () => void;
  drop: () => void;
  moveTo: (clusterId: number) => void;
  setHead: () => void;
  clear: () => void;
  competitor: () => void;
  write: () => void;
};

/** One row docked under the table: what is picked, the two quick verdicts, a menu, the two ways forward. */
export function BulkBar({ picked, chosen, sending, done, clusters, canSetHead, keep, drop, moveTo, setHead, clear, competitor, write }: Props) {
  const idle = sending || chosen === 0;
  return (
    <div className="bulk-bar" role="region" aria-label="Thao tác với từ đã chọn">
      <span className="text-sm whitespace-nowrap">
        Đã chọn {picked}
        {chosen !== picked && ` (${chosen} đang hiện)`}
      </span>
      <button type="button" className={`${button} px-2.5 whitespace-nowrap`} disabled={idle} onClick={keep}>
        Giữ
      </button>
      <button type="button" className={`${button} px-2.5 whitespace-nowrap`} disabled={idle} onClick={drop}>
        Loại
      </button>
      <details className="menu menu-up">
        <summary className={`${button} px-2.5 whitespace-nowrap`}>Thêm</summary>
        <div>
          {/* Moves made before the run is done would be overwritten by the real grouping. */}
          {done && clusters.length > 0 && (
            <select aria-label="Chuyển từ đã chọn sang cụm" className={`${field} mb-1 w-full`} value="" disabled={idle} onChange={(e) => e.target.value && moveTo(Number(e.target.value))}>
              <option value="">Chuyển sang cụm…</option>
              {clusters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
          )}
          {done && canSetHead && (
            <button type="button" disabled={sending} onClick={setHead}>
              Đặt làm từ chính
            </button>
          )}
          {/* Too wide for one row on a narrow screen, so it moves into this menu there. */}
          {done && (
            <button type="button" className="xl:hidden" onClick={competitor}>
              Nghiên cứu đối thủ
            </button>
          )}
          <button type="button" onClick={clear}>
            Bỏ chọn tất cả
          </button>
        </div>
      </details>
      <span className="ml-auto flex items-center gap-2">
        <button type="button" className={`${button} hidden whitespace-nowrap xl:inline-flex`} disabled={!done} onClick={competitor}>
          Nghiên cứu đối thủ
        </button>
        <button type="button" className={`${primary} px-2.5 whitespace-nowrap`} disabled={!done} onClick={write}>
          Viết bài luôn
        </button>
      </span>
    </div>
  );
}

"use client"; // what the rules say about the outline or the article, grouped by blocking vs advice

import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, Problem } from "../../../_components/ui";

/** H (and legacy B) block approval; W is advice only (spec §7). */
const GROUPS = [
  { id: "block", label: "Phải sửa trước khi duyệt", levels: ["H", "B"], badge: "badge-danger", open: true },
  { id: "advice", label: "Gợi ý", levels: ["W"], badge: "", open: false },
] as const;

type Props = {
  report: RuleReportDto | null;
  judge: () => Promise<void>;
  /** Buttons for one finding, e.g. "AI sửa" and "Cho qua". */
  actions?: (finding: FindingDto) => React.ReactNode;
  /** Findings the user let pass: still listed, but not counted as open. */
  skips?: Skip[];
};

const passed = (f: FindingDto, skips: Skip[]) => skips.some((s) => s.ruleId === f.ruleId && (s.quote ?? "") === (f.quote ?? ""));

export function RulePanel({ report, judge, actions, skips = [] }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Record<string, boolean>>({ block: true, advice: false });

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await judge();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card flex flex-col gap-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Kiểm tra quy tắc</h2>
        <button type="button" className={button} disabled={busy} onClick={run}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? "AI đang chấm…" : "Chấm kỹ (AI)"}
        </button>
      </header>
      {error && <Problem message={error} />}
      {!report && <p className="text-sm text-muted">Chưa chấm.</p>}
      {report && report.findings.length === 0 && <p className="text-sm text-muted">Không có lỗi nào.</p>}
      {report &&
        GROUPS.map((group) => {
          const found = report.findings.filter((f) => (group.levels as readonly string[]).includes(f.level));
          if (found.length === 0) return null;
          return (
            <details
              key={group.id}
              open={open[group.id]}
              onToggle={(e) => {
                const value = e.currentTarget.open;
                setOpen((o) => (o[group.id] === value ? o : { ...o, [group.id]: value }));
              }}
            >
              <summary className="cursor-pointer text-sm">
                <span className={`badge ${group.badge}`}>
                  {group.label} ({found.filter((f) => !passed(f, skips)).length})
                  {found.some((f) => passed(f, skips)) && ` · ${found.filter((f) => passed(f, skips)).length} đã cho qua`}
                </span>
              </summary>
              <ul className="mt-2 flex flex-col gap-2">
                {found.map((f, i) => (
                  <li key={`${f.ruleId}-${i}`} className="rounded-lg border border-line p-2 text-sm">
                    <p>
                      <span className="text-muted">{f.ruleId}</span> {f.message}
                    </p>
                    {f.quote && <p className="mt-1 text-muted italic">“{f.quote}”</p>}
                    {actions && <div className="mt-2 flex flex-wrap gap-2">{actions(f)}</div>}
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
    </section>
  );
}
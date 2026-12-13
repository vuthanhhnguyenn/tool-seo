"use client"; // what the rules say about the outline or the article, grouped by blocking vs advice

import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { button, Problem, TaskLoading } from "../../../_components/ui";

/** H (and legacy B) block approval; W is advice only (spec §7). */
const GROUPS = [
  { id: "block", levels: ["H", "B"] },
  { id: "advice", levels: ["W"] },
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
      {busy && <TaskLoading label="AI đang chấm bài…" />}
      {error && <Problem message={error} />}
      {!report && <StatusBadge tone="idle" label="Chưa chấm" />}
      {report && report.findings.length === 0 && <StatusBadge {...statusInfo("rule", "pass")} />}
      {report &&
        GROUPS.map((group) => {
          const found = report.findings.filter((f) => (group.levels as readonly string[]).includes(f.level));
          if (found.length === 0) return null;
          const status = statusInfo("rule", group.levels[0]);
          const skipped = found.filter((finding) => passed(finding, skips)).length;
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
                <StatusBadge tone={status.tone} label={`${status.label} (${found.length - skipped})${skipped ? ` · ${skipped} đã cho qua` : ""}`} />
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

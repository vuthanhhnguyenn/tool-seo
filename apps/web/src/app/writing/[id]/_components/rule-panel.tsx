"use client"; // what the rules say about the outline or the article, grouped by blocking vs advice

import type { FindingDto, RuleReportDto, Skip } from "@seo/shared";
import { sameSkip } from "../_utils/draft-stream";
import type { Location } from "../_utils/finding-location";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { button, Problem, TaskLoading } from "../../../_components/ui";

/** H (and legacy B) block approval; W is advice only (spec §7). */
const GROUPS = [
  { id: "block", levels: ["H", "B"] },
  { id: "advice", levels: ["W"] },
  { id: "skipped", levels: ["H", "B", "W"] },
] as const;

type Props = {
  report: RuleReportDto | null;
  autoFixed?: { count: number; ruleIds: string[] } | null;
  judge: () => Promise<void>;
  /** Buttons for one finding, e.g. "AI sửa" and "Cho qua". */
  actions?: (finding: FindingDto) => React.ReactNode;
  /** Findings the user let pass: still listed, but not counted as open. */
  skips?: Skip[];
  navigate?: (finding: FindingDto, trigger: HTMLButtonElement) => void;
  positions?: ReadonlyMap<FindingDto, readonly Location[]>;
  active?: FindingDto;
  choices?: React.ReactNode;
  navigation?: React.ReactNode;
};


export function RulePanel({ report, autoFixed, judge, actions, skips = [], navigate, positions, active, choices, navigation }: Props) {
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
        <h2 className="font-semibold">Kiểm tra bài</h2>
        <button type="button" className={button} disabled={busy} onClick={run}>
          {busy && <span className="spinner" aria-hidden="true" />}
          {busy ? "AI đang chấm…" : "Chấm kỹ (AI)"}
        </button>
      </header>
      {navigation}
      {busy && <TaskLoading label="AI đang chấm bài…" />}
      {error && <Problem message={error} />}
      {!report && <StatusBadge tone="idle" label="Chưa chấm" />}
      {report && report.findings.length === 0 && <StatusBadge {...statusInfo("rule", "pass")} />}
      {GROUPS.map((group) => {
          const summary = group.id === "advice" && !!autoFixed?.count && (
            <details>
              <summary className="cursor-pointer text-sm">AI đã tự sửa {autoFixed.count} chỗ</summary>
              <ul className="mt-1 text-sm text-muted">{autoFixed.ruleIds.map(id => <li key={id}>{id}</li>)}</ul>
            </details>
          );
          if (!report) return summary || null;
          const found = report.findings.filter((f) => (group.levels as readonly string[]).includes(f.level) && (group.id === "skipped") === skips.some((s) => sameSkip(f, s, report.findings)));
          if (found.length === 0) return summary || null;
          const status = statusInfo("rule", group.levels[0]);
          return (
            <div key={group.id}>
            {summary}
            <details
              open={open[group.id]}
              onToggle={(e) => {
                const value = e.currentTarget.open;
                setOpen((o) => (o[group.id] === value ? o : { ...o, [group.id]: value }));
              }}
            >
              <summary className="cursor-pointer text-sm">
                <StatusBadge tone={group.id === "block" ? status.tone : "idle"} label={`${group.id === "skipped" ? "Đã cho qua" : group.id === "advice" ? "Gợi ý thêm" : status.label} (${found.length})`} />
              </summary>
              {(group.id === "block" || open[group.id]) && <ul className="mt-2 flex flex-col gap-2">
                {found.map((f, i) => {
                  const hits = positions?.get(f);
                  const isActive = active === f;
                  return (
                    <li key={`${f.ruleId}-${f.target?.index}-${f.target?.start}-${f.quote}-${i}`} data-active={isActive || undefined} className="rounded-lg border border-line p-2 text-sm [overflow-wrap:anywhere] data-[active=true]:border-accent data-[active=true]:bg-raised">
                      {navigate ? (
                        <button
                          type="button"
                          aria-current={isActive || undefined}
                          className="flex w-full flex-col gap-1 rounded-sm text-left hover:text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                          onClick={(e) => navigate(f, e.currentTarget)}
                        >
                          <span className="font-medium">{f.message}</span>
                          {f.quote && <span className="line-clamp-3 text-muted italic">“{f.quote}”</span>}
                          <span className="text-xs text-accent">
                            {f.ruleId} · {hits ? (
                              hits.length ? `${hits.length} vị trí${hits.some(hit => hit.approximate) ? " · Có khớp gần đúng" : ""}`
                                : "Xem hướng dẫn"
                            ) : f.quote || f.target ? "Đến vị trí lỗi →" : "Xem hướng dẫn"}
                          </span>
                        </button>
                      ) : <><p>{f.ruleId} {f.message}</p>{f.quote && <p className="mt-1 text-muted italic">“{f.quote}”</p>}</>}
                      {isActive && choices}
                      {actions && <div className="mt-2 flex flex-wrap gap-2">{actions(f)}</div>}
                    </li>
                  );
                })}
              </ul>}
            </details>
            </div>
          );
        })}
    </section>
  );
}

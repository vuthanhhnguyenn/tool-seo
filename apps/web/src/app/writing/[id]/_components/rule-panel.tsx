"use client"; // what the rules say about the outline or the article

import type { FindingDto, RuleReportDto } from "@seo/shared";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { button, Problem } from "../../../_components/ui";

const LEVELS = [
  { id: "H", label: "Chặn", badge: "badge-danger" },
  { id: "B", label: "Cần sửa hoặc bỏ qua", badge: "badge-orange" },
  { id: "W", label: "Nên xem", badge: "" },
] as const;

type Props = {
  report: RuleReportDto | null;
  judge: () => Promise<void>;
  /** Buttons for one finding, e.g. "AI sửa" and "Bỏ qua". */
  actions?: (finding: FindingDto) => React.ReactNode;
};

export function RulePanel({ report, judge, actions }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        LEVELS.map((level) => {
          const found = report.findings.filter((f) => f.level === level.id);
          if (found.length === 0) return null;
          return (
            <div key={level.id} className="flex flex-col gap-2">
              <p className="text-sm">
                <span className={`badge ${level.badge}`}>
                  {level.label} ({found.length})
                </span>
              </p>
              <ul className="flex flex-col gap-2">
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
            </div>
          );
        })}
    </section>
  );
}

"use client"; // nothing is searched until the user approves a number here

import { QuoteSchema } from "@seo/shared";
import { useState } from "react";
import { useLoad } from "@/lib/use-load";
import { Card, field, primary, Problem } from "../../../_components/ui";
import type { Send } from "./run-view";

export function BudgetGate({ runId, send }: { runId: number; send: Send }) {
  const quote = useLoad(QuoteSchema, `research/runs/${runId}/quote`);
  const [chosen, setChosen] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const q = quote.data;
  const most = q ? Math.min(q.need, q.cap) : 0;
  const lookups = chosen ?? most;

  return (
    <Card title="Duyệt lượt tra Google">
      {quote.error && <Problem message={quote.error} retry={quote.reload} />}
      {!q && !quote.error && (
        <div role="status" aria-label="Đang tính số lượt tra" className="flex flex-col gap-2">
          <div className="skeleton h-4 w-48" />
          <div className="skeleton h-4 w-72" />
          <div className="skeleton h-4 w-60" />
        </div>
      )}
      {q && (
        <>
          <p className="text-sm text-muted">
            Cần {q.need} lượt · có sẵn {q.cached} · tối đa {q.cap}
            {q.waiting > 0 && ` · ${q.waiting} từ chờ đợt sau`}
            {q.creditsLeft !== null && ` · còn ${q.creditsLeft} điểm`}
          </p>
          <label className="flex items-center gap-2 text-sm">
            Số lượt
            <input
              type="number"
              className={`${field} w-20`}
              min={0}
              max={most}
              value={lookups}
              onChange={(e) => setChosen(Math.max(0, Math.min(most, Number(e.target.value))))}
            />
            <span>= {lookups * 2} điểm</span>
          </label>
          {busy && <span className="spinner" aria-hidden="true" />}
          <button
            type="button"
            className={`${primary} self-start`}
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await send(`research/runs/${runId}/search`, "POST", { lookups });
              setBusy(false);
            }}
          >
            Tra và phân cụm
          </button>
        </>
      )}
    </Card>
  );
}

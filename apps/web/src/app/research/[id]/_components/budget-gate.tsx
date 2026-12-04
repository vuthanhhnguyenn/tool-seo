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
    <Card title="Duyệt hạn mức tra Google">
      {quote.error && <Problem message={quote.error} retry={quote.reload} />}
      {!q && !quote.error && <p>Đang tính...</p>}
      {q && (
        <>
          <p className="text-sm">
            Cần {q.need} lượt tra, đã có sẵn {q.cached} từ. Trần mỗi đợt là {q.cap} lượt
            {q.waiting > 0 && `, ${q.waiting} từ sẽ phải chờ đợt sau`}.
            {q.creditsLeft !== null && ` Còn ${q.creditsLeft} điểm.`}
          </p>
          <label className="flex items-center gap-2 text-sm">
            Số lượt cho phép
            <input
              type="number"
              className={`${field} w-20`}
              min={0}
              max={most}
              value={lookups}
              onChange={(e) => setChosen(Math.max(0, Math.min(most, Number(e.target.value))))}
            />
            <span>tốn tối đa {lookups * 2} điểm</span>
          </label>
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
            Đồng ý và phân cụm
          </button>
        </>
      )}
    </Card>
  );
}

"use client"; // polls one run and lets the user review and edit it

import { ProductGroupSchema, RunDetailSchema, type RunDetailDto } from "@seo/shared";
import { useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { anything, jsonBody, useLoad } from "@/lib/use-load";
import { button, Card, Problem } from "../../../_components/ui";
import { BUSY, RUN_STATUS } from "../../_components/labels";
import { BudgetGate } from "./budget-gate";
import { ClusterList } from "./cluster-list";
import { KeywordTable } from "./keyword-table";

const Groups = ProductGroupSchema.array();
const isBusy = (d: RunDetailDto) => BUSY.includes(d.run.status);

export type Send = (path: string, method: string, body?: unknown) => Promise<void>;

export function RunView({ runId }: { runId: number }) {
  const [version, setVersion] = useState(0);
  const detail = useLoad(RunDetailSchema, `research/runs/${runId}?v=${version}`, isBusy);
  const groups = useLoad(Groups, "catalog/groups");
  const [problem, setProblem] = useState<string | null>(null);

  const send: Send = async (path, method, body) => {
    setProblem(null);
    try {
      await callBe(anything, path, jsonBody(method, body ?? {}));
    } catch (cause) {
      setProblem(errorMessage(cause));
    }
    setVersion((v) => v + 1);
  };

  async function rerun(step: "filter" | "cluster") {
    const path = `research/runs/${runId}/rerun`;
    try {
      await callBe(anything, path, jsonBody("POST", { step, confirm: false }));
      setVersion((v) => v + 1);
    } catch (cause) {
      const message = errorMessage(cause);
      // The BE refuses when user edits would be lost and says how many.
      if (message.startsWith("Chạy lại sẽ mất")) {
        if (window.confirm(`${message}. Vẫn chạy lại?`)) await send(path, "POST", { step, confirm: true });
      } else setProblem(message);
    }
  }

  const d = detail.data;
  if (!d) return detail.error ? <Problem message={detail.error} retry={detail.reload} /> : <p>Đang tải...</p>;
  const waiting = d.keywords.some((k) => k.serpState === "pending" || k.serpState === "failed");

  return (
    <>
      <Card title={RUN_STATUS[d.run.status]}>
        <p className="text-sm">Từ gốc: {d.run.seeds.join(", ")}</p>
        {d.run.error && <Problem message={d.run.error} />}
        {detail.error && <Problem message={detail.error} />}
        {problem && <Problem message={problem} />}
        {d.run.notes.length > 0 && (
          <details className="text-sm">
            <summary>Ghi chú của lượt chạy ({d.run.notes.length})</summary>
            <ul className="list-disc pl-5">
              {d.run.notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </details>
        )}
        {!isBusy(d) && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className={button} onClick={() => rerun("filter")}>
              Lọc lại
            </button>
            <button type="button" className={button} onClick={() => rerun("cluster")}>
              Phân cụm lại
            </button>
            {d.run.status === "done" && waiting && (
              <button type="button" className={button} onClick={() => send(`research/runs/${runId}/reopen`, "POST")}>
                Tra tiếp các từ còn chờ
              </button>
            )}
          </div>
        )}
      </Card>
      {d.run.status === "awaiting_budget" && <BudgetGate key={version} runId={runId} send={send} />}
      <ClusterList detail={d} send={send} />
      <KeywordTable detail={d} groups={groups.data ?? []} send={send} />
    </>
  );
}

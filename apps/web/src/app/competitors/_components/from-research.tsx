"use client"; // picks a cluster from keyword research instead of typing a keyword

import { effective, RunDetailSchema, RunSchema } from "@seo/shared";
import { useState } from "react";
import { errorMessage } from "@/lib/be-client";
import { startFromCluster } from "@/lib/competitor-handoff";
import { useList, useLoad } from "@/lib/use-load";

const RunList = RunSchema.array();
const field = "rounded-lg border border-line bg-surface px-3 py-2 text-sm";
const submit = "rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-50";

type Started = (runId: number, jobId: string) => void;

export function FromResearch({ onStarted }: { onStarted: Started }) {
  const runs = useList(RunList, "research/runs");
  const done = runs.data?.filter((r) => r.status === "done") ?? [];
  const [chosen, setChosen] = useState<number | null>(null);
  const runId = chosen ?? done[0]?.id;

  if (runs.error) return <p role="alert" className="text-sm text-danger">{runs.error}</p>;
  if (!runs.data)
    return (
      <div role="status" aria-label="Đang tải" className="flex flex-col gap-2">
        <div className="skeleton h-4 w-48" />
        <div className="skeleton h-4 w-72" />
        <div className="skeleton h-4 w-60" />
      </div>
    );
  if (!runId) return <p className="text-sm">Chưa có lượt nghiên cứu từ khóa nào chạy xong.</p>;

  return (
    <div className="flex min-w-[260px] flex-1 flex-wrap gap-2">
      <select aria-label="Lượt nghiên cứu từ khóa" className={field} value={runId} onChange={(e) => setChosen(Number(e.target.value))}>
        {done.map((r) => (
          <option key={r.id} value={r.id}>
            #{r.id} · {r.seeds.join(", ")}
          </option>
        ))}
      </select>
      <Clusters key={runId} runId={runId} onStarted={onStarted} />
    </div>
  );
}

function Clusters({ runId, onStarted }: { runId: number; onStarted: Started }) {
  const detail = useLoad(RunDetailSchema, `research/runs/${runId}`);
  const [chosen, setChosen] = useState<number | null>(null);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  const clusters = detail.data?.clusters ?? [];
  const clusterId = chosen ?? clusters[0]?.id;
  const keyword = (id: number) => detail.data?.keywords.find((k) => k.id === id)?.text ?? "";

  async function start() {
    if (!clusterId) return;
    setState({ busy: true });
    try {
      const run = await startFromCluster(clusterId);
      setState({});
      onStarted(run.runId, run.jobId);
    } catch (cause) {
      setState({ error: errorMessage(cause) });
    }
  }

  if (detail.error) return <p role="alert" className="text-sm text-danger">{detail.error}</p>;
  if (!detail.data)
    return (
      <div role="status" aria-label="Đang tải cụm" className="flex flex-col gap-2">
        <div className="skeleton h-4 w-48" />
        <div className="skeleton h-4 w-72" />
        <div className="skeleton h-4 w-60" />
      </div>
    );
  if (!clusterId) return <p className="text-sm">Lượt này không có cụm nào.</p>;

  return (
    <>
      <select aria-label="Cụm từ khóa" className={`${field} min-w-0 flex-1`} value={clusterId} onChange={(e) => setChosen(Number(e.target.value))}>
        {clusters.map((c) => (
          <option key={c.id} value={c.id}>
            {effective(c.name)} · từ chính: {keyword(effective(c.headKeywordId))}
          </option>
        ))}
      </select>
      <button type="button" className={submit} disabled={state.busy} onClick={start}>
        {state.busy && <span className="spinner" aria-hidden="true" />}
        {state.busy ? "Đang tạo..." : "Tìm & phân tích"}
      </button>
      {state.error && <p role="alert" className="w-full text-sm text-danger">{state.error}</p>}
    </>
  );
}

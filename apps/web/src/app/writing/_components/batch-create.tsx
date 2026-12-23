"use client";

import {
  RunDetailSchema,
  RunSchema,
  type WritingBatchPreview,
  type WritingBatchSelection,
} from "@seo/shared";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { useList } from "@/lib/use-load";
import { field, Problem } from "../../_components/ui";
import { clusterRows } from "../../research/[id]/_utils/clusters";
import { createWritingBatch, previewWritingBatch } from "../_utils/batch-api";
import { BatchComposer } from "./batch-composer";

const Runs = RunSchema.array();
type Cluster = { id: number; keyword: string };

export function BatchCreate({ mock, live, maxTopics }: { mock: boolean; live: boolean; maxTopics?: number }) {
  const router = useRouter();
  const [selected, setSelected] = useState<"mock" | "live">("mock");
  const mode = !mock ? "live" : !live ? "mock" : selected;
  const requestIds = useRef(new Map<string, string>());

  async function start(selection: WritingBatchSelection, preview: WritingBatchPreview) {
    const key = `${preview.mode}:${preview.estimateVersion}`;
    const requestId = requestIds.current.get(key) ?? globalThis.crypto.randomUUID();
    requestIds.current.set(key, requestId);
    const result = await createWritingBatch(selection, preview, requestId);
    router.push(`/writing/batches/${encodeURIComponent(result.batchId)}`);
  }

  const modePicker = mock && live && (
    <label className="grid gap-1">
      <span className="font-medium">Chế độ viết</span>
      <select className={field} value={mode} onChange={(event) => setSelected(event.target.value === "live" ? "live" : "mock")}>
        <option value="mock">Mock (chạy thử)</option>
        <option value="live">Live (tính phí)</option>
      </select>
    </label>
  );
  const props = { modePicker, maxTopics, onPreview: previewWritingBatch, onStart: start };
  return mode === "live"
    ? <BatchComposer mode="live" clusters={[]} {...props} />
    : <MockBatchComposer {...props} />;
}

function MockBatchComposer(props: Pick<React.ComponentProps<typeof BatchComposer>, "modePicker" | "maxTopics" | "onPreview" | "onStart">) {
  const runs = useList(Runs, "research/runs");
  const [runId, setRunId] = useState("");
  const [clusters, setClusters] = useState<Cluster[]>([]);
  const [clusterError, setClusterError] = useState("");
  const [loadingClusters, setLoadingClusters] = useState(false);
  const finishedRuns = runs.data?.filter(({ status }) => status === "done") ?? [];

  async function loadClusters(id: string) {
    setRunId(id);
    setClusters([]);
    setClusterError("");
    if (!id) return;
    setLoadingClusters(true);
    try {
      const detail = await callBe(RunDetailSchema, `research/runs/${encodeURIComponent(id)}`);
      setClusters(clusterRows(detail).map(({ cluster, title }) => ({ id: cluster.id, keyword: title })));
    } catch (cause) {
      setClusterError(errorMessage(cause));
    } finally {
      setLoadingClusters(false);
    }
  }

  return (
    <BatchComposer
      clusters={clusters}
      clusterPicker={(
        <div className="grid gap-1">
          {finishedRuns.length > 0 && (
            <label className="grid gap-1">
              <span className="font-medium">Lượt nghiên cứu từ khóa</span>
              <select className={field} value={runId} disabled={loadingClusters} onChange={(event) => void loadClusters(event.target.value)}>
                <option value="">Chọn lượt để tìm cụm</option>
                {finishedRuns.map(({ id, seeds }) => <option key={id} value={id}>{seeds.join(", ")} (#{id})</option>)}
              </select>
            </label>
          )}
          {loadingClusters && <p role="status" className="hint">Đang tải cụm từ khóa…</p>}
          {runs.error && <Problem message={runs.error} retry={runs.reload} />}
          {clusterError && <Problem message={clusterError} retry={() => void loadClusters(runId)} />}
          {runId && !loadingClusters && !clusterError && clusters.length === 0 && <p className="hint">Lượt này chưa có cụm từ khóa.</p>}
        </div>
      )}
      {...props}
    />
  );
}

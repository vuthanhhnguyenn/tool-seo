"use client"; // starts the AI location step for a run and follows its job

import { StatusBadge } from "../../../_components/status";
import { statusInfo } from "../../../_utils/status.util";
import { JobStatusSchema, RunStartedSchema } from "@seo/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, primary } from "../../../_components/ui";

type Props = { runId: number; gathered: boolean; busy: boolean; onFinished: () => void };

const RUNNING = (job: { state: string }) => ["waiting", "active", "delayed", "unknown"].includes(job.state);

export function LocationGather({ runId, gathered, busy, onFinished }: Props) {
  const [jobId, setJobId] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setStarting(true);
    setError(null);
    setFinished(false);
    try {
      const { jobId } = await callBe(RunStartedSchema, `research/runs/${runId}/locations`, jsonBody("POST", {}));
      setJobId(jobId);
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setStarting(false);
  }

  const running = starting || (jobId !== null && !finished);

  return (
    <div className="flex flex-col gap-2 rounded-md bg-surface p-3">
      {!gathered && <p className="text-sm text-muted">AI sẽ đọc từng từ khóa và gom các địa điểm được nhắc tới. Chạy lại không ghi đè địa điểm bạn đã sửa.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={gathered ? button : primary} disabled={busy || running} onClick={start}>
          {running && <span className="spinner" aria-hidden="true" />}
          {gathered ? "Gom lại" : "Gom địa điểm"}
        </button>
        {error && (
          <span role="alert" className="text-sm text-danger">
            {error}
          </span>
        )}
      </div>
      {jobId && (
        <JobProgress
          key={jobId}
          jobId={jobId}
          onFinished={() => {
            setFinished(true);
            onFinished();
          }}
        />
      )}
    </div>
  );
}

function JobProgress({ jobId, onFinished }: { jobId: string; onFinished: () => void }) {
  const job = useLoad(JobStatusSchema, `jobs/${jobId}`, RUNNING, 1500);
  const called = useRef(false);
  const finish = useCallback(() => {
    if (called.current) return;
    called.current = true;
    onFinished();
  }, [onFinished]);

  useEffect(() => {
    if (job.data?.state === "completed" || job.data?.state === "failed") finish();
  }, [job.data?.state, finish]);

  if (job.error)
    return (
      <span role="alert" className="text-sm text-danger">
        {job.error}
      </span>
    );
  if (!job.data) return <p className="text-sm text-muted"><span className="spinner" aria-hidden="true" />Đang gom địa điểm...</p>;

  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      {RUNNING(job.data) && <span className="spinner" aria-hidden="true" />}
      <StatusBadge {...statusInfo("job", job.data.state === "unknown" ? "active" : job.data.state)} />
      <progress className="h-2 min-w-24 flex-1" value={job.data.progress} max={100} aria-label="Tiến độ gom địa điểm" />
      <span className="shrink-0 tabular-nums">{job.data.progress}%</span>
      {job.data.error && <span className="w-full text-danger">{job.data.error}</span>}
    </div>
  );
}

"use client"; // starts the AI location step for a run and follows its job

import { JobStatusSchema, RunStartedSchema } from "@seo/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";
import { jsonBody, useLoad } from "@/lib/use-load";
import { button, primary, TaskLoading } from "../../../_components/ui";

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
      {!gathered && <p className="text-sm text-muted">AI tìm các địa điểm có trong danh sách từ khóa. Khi chạy lại, những địa điểm bạn đã sửa vẫn được giữ nguyên.</p>}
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
  if (!job.data) return <TaskLoading label="AI đang gom địa điểm…" />;

  if (job.data.state === "failed") return <span role="alert" className="text-sm text-danger">{job.data.error ?? "Không gom được địa điểm."}</span>;
  if (job.data.state === "completed") return <p role="status" className="text-sm text-muted">Đã gom xong địa điểm.</p>;
  return <TaskLoading label="AI đang gom địa điểm…" progress={job.data.progress} detail={job.data.error ?? undefined} />;
}

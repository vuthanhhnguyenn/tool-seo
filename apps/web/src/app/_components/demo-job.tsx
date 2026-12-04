"use client"; // starts a background job and polls its progress

import { CreateJobResponseSchema, JobStatusSchema, type JobStatus } from "@seo/shared";
import { useEffect, useState } from "react";
import { callBe, errorMessage } from "@/lib/be-client";

const POLL_MS = 2000;

export function DemoJob() {
  const [jobId, setJobId] = useState<string | null>(null);
  const [status, setStatus] = useState<JobStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const finished = status?.state === "completed" || status?.state === "failed";
  const running = starting || (jobId !== null && !finished);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const next = await callBe(JobStatusSchema, `jobs/${jobId}`);
        if (!active) return;
        setStatus(next);
        setError(null);
        if (next.state === "completed" || next.state === "failed") return;
      } catch (cause) {
        // Keep polling: the BE or tunnel may come back.
        if (!active) return;
        setError(errorMessage(cause));
      }
      timer = setTimeout(poll, POLL_MS);
    }

    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [jobId]);

  async function start() {
    setStarting(true);
    setJobId(null);
    setStatus(null);
    setError(null);
    try {
      setJobId((await callBe(CreateJobResponseSchema, "jobs/demo", { method: "POST" })).jobId);
    } catch (cause) {
      setError(errorMessage(cause));
    }
    setStarting(false);
  }

  const progress = status?.progress ?? 0;
  const result = status?.result as { runId?: number } | undefined;

  return (
    <section className="card">
      <h2 className="font-semibold">Job demo</h2>
      <button type="button" onClick={start} disabled={running} className="btn mt-2">
        {running ? "Đang chạy..." : "Chạy job demo"}
      </button>
      {jobId && (
        <div className="mt-3">
          <progress value={progress} max={100} aria-label="Tiến độ" className="w-full" />
          <p>{progress}%</p>
        </div>
      )}
      {status?.state === "completed" && <p>Hoàn thành, mã lượt chạy: {result?.runId}</p>}
      {status?.state === "failed" && <p className="text-danger">Job lỗi: {status.error}</p>}
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

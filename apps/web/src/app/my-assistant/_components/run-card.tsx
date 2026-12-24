"use client";

import Link from "next/link";
import { useState } from "react";
import { JobStatusSchema, RunDetailSchema, type ClaudeRunRef, type JobStatus, type RunDetailDto } from "@seo/shared";
import { useLoad } from "@/lib/use-load";
import { StepMark } from "../../_components/task-progress";
import { TaskLoading } from "../../_components/ui";
import { BUSY } from "../../research/_components/labels";
import { ResearchProgress, runCounts } from "../../research/_components/research-progress";

type Props = { run: ClaudeRunRef; onRead?: () => void };

const runBusy = (d: RunDetailDto) => BUSY.includes(d.run.status);
const nextJob = (job: JobStatus): string | null => {
  const next = (job.result as { nextJobId?: unknown } | null | undefined)?.nextJobId;
  return typeof next === "string" ? next : null;
};
const jobBusy = (job: JobStatus) => ["waiting", "active", "delayed"].includes(job.state);

function Finished({ ok, text, href, link, onRead }: { ok: boolean; text: string; href: string; link: string; onRead?: () => void }) {
  return (
    <>
      <p role="status" className="step-row text-[15px]"><StepMark state={ok ? "done" : "failed"} /><span className="min-w-0 flex-1">{text}</span></p>
      <div className="flex flex-wrap items-center gap-2">
        {ok && onRead && <button type="button" className="btn btn-primary rounded-full pointer-coarse:min-h-11" onClick={onRead}>Nhờ Claude đọc kết quả</button>}
        <Link href={href} className="btn rounded-full pointer-coarse:min-h-11">{link}</Link>
      </div>
    </>
  );
}

function KeywordRun({ run, onRead }: Props) {
  const { data, error } = useLoad(RunDetailSchema, `research/runs/${run.id}`, runBusy, 2000, true);
  const place = { href: `/research/${run.id}`, link: `Mở lượt ${run.id}` };
  if (!data) return error ? <Finished ok={false} text={error} {...place} /> : <div className="skeleton h-16" role="status" aria-label="Đang tải" />;
  if (runBusy(data))
    return (
      <>
        <ResearchProgress detail={data} />
        <Link href={place.href} className="btn self-start rounded-full pointer-coarse:min-h-11">{place.link}</Link>
      </>
    );
  if (data.run.status === "failed") return <Finished ok={false} text={data.run.error ?? "Lượt này bị lỗi"} {...place} />;
  return <Finished ok text={`Đã xong: ${runCounts(data)}.`} {...place} onRead={onRead} />;
}

function CompetitorRun({ run, onRead }: Props) {
  const [jobId, setJobId] = useState(run.jobId ?? "");
  const { data, dataPath, error } = useLoad(JobStatusSchema, jobId ? `jobs/${jobId}` : null, jobBusy, 2000);
  const place = { href: `/competitors?run=${run.id}`, link: `Mở lượt ${run.id}` };
  const job = dataPath === `jobs/${jobId}` ? data : null;
  // One run is several jobs, each naming the one after it.
  const next = job?.state === "completed" ? nextJob(job) : null;
  if (next && next !== jobId) setJobId(next);
  // The queue forgets old jobs, the run itself is still there.
  if (error && !data) return <Finished ok text="Lượt này không còn chạy." {...place} onRead={onRead} />;
  if (job?.state === "failed") return <Finished ok={false} text={job.error ?? "Lượt này bị lỗi"} {...place} />;
  if (job && !next && !jobBusy(job)) return <Finished ok text="Đã phân tích xong." {...place} onRead={onRead} />;
  return (
    <>
      <TaskLoading label={job?.label ?? "Đang chuẩn bị bước tiếp theo"} progress={job?.progress} />
      <Link href={place.href} className="btn self-start rounded-full pointer-coarse:min-h-11">{place.link}</Link>
    </>
  );
}

/** A run Claude started: it goes on after the answer, so its progress stays in the conversation. */
export function RunCard({ run, onRead }: Props) {
  const keywords = run.type === "keywords";
  return (
    <section className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4" aria-label={`Tiến độ lượt ${run.id}`}>
      <h3 className="text-[15px] font-semibold">{keywords ? "Nghiên cứu từ khóa" : "Phân tích đối thủ"}, lượt {run.id}</h3>
      {keywords ? <KeywordRun run={run} onRead={onRead} /> : <CompetitorRun key={run.jobId} run={run} onRead={onRead} />}
    </section>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { callBe, errorMessage } from "@/lib/be-client";

const JobSchema = z.object({ jobId: z.string() });
const RunningSchema = z.array(z.object({ jobId: z.string(), index: z.number() }));
const StatusesSchema = z.array(z.object({
  jobId: z.string(), state: z.string(), error: z.string().nullable(), queueMs: z.number().nullable(), generationMs: z.number().nullable(),
}));
/** A picture being made on the server: `index` is its place in the article's list. */
export type ImageJob = z.infer<typeof RunningSchema>[number];

const post = (body: unknown) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

type Options = {
  articleId: number;
  /** At least one picture is ready. */
  onDone: () => Promise<void>;
  onProblem: (message: string) => void;
};

/** The pictures being made for an article. The server keeps the list, so leaving or reloading the page loses none. */
export function useImageJobs({ articleId, onDone, onProblem }: Options) {
  const [jobs, setJobs] = useState<ImageJob[]>([]);
  const handlers = useRef({ onDone, onProblem });
  useEffect(() => { handlers.current = { onDone, onProblem }; });
  const drop = useCallback((ids: string[]) => setJobs((all) => all.filter((job) => !ids.includes(job.jobId))), []);

  useEffect(() => {
    let left = false;
    callBe(RunningSchema, `article-image-jobs?articleId=${articleId}`)
      .then((running) => {
        if (!left) setJobs((all) => [...all, ...running.filter((job) => !all.some((known) => known.jobId === job.jobId))]);
      })
      .catch(() => undefined);
    return () => { left = true; };
  }, [articleId]);

  useEffect(() => {
    if (jobs.length === 0) return;
    let checking = false;
    let left = false;
    const timer = setInterval(async () => {
      if (checking) return;
      checking = true;
      try {
        const results = await callBe(StatusesSchema, "article-image-jobs/status", post({ jobIds: jobs.map((job) => job.jobId) }));
        // Cancelled or started meanwhile: the next round asks about the new list.
        if (left) return;
        const finished = results.filter((result) => result.state === "completed" || result.state === "failed");
        for (const result of finished) {
          if (result.state === "failed") handlers.current.onProblem(result.error || "Không tạo được ảnh. Hãy thử lại.");
          else console.info("[image-timing] job", { jobId: result.jobId, queueMs: result.queueMs, generationMs: result.generationMs });
        }
        if (finished.some((result) => result.state === "completed")) await handlers.current.onDone();
        if (finished.length) drop(finished.map((result) => result.jobId));
      } catch {
        // The jobs go on in the backend: a lost request only means asking again at the next tick.
      } finally {
        checking = false;
      }
    }, 3000);
    return () => { left = true; clearInterval(timer); };
  }, [jobs, drop]);

  /** Paid: only ever called from a button. `change` alters the present picture instead of making a new one. */
  async function start(draftVersionId: number, indexes: number[], accept: boolean, change?: string) {
    const started = await Promise.allSettled(indexes.map(async (index) =>
      ({ index, ...(await callBe(JobSchema, "article-image-jobs", post({ articleId, draftVersionId, index, accept, change }))) })));
    setJobs((all) => [...all, ...started.flatMap((result) => (result.status === "fulfilled" ? [result.value] : []))]);
    const failed = started.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") onProblem(errorMessage(failed.reason));
  }

  async function cancel(ids: string[]) {
    try {
      await callBe(z.object({ cancelled: z.boolean() }), "article-image-jobs/cancel", post({ jobIds: ids }));
      drop(ids);
      // One may have finished just before.
      await onDone();
    } catch (cause) {
      onProblem(errorMessage(cause));
    }
  }

  return { jobs, start, cancel };
}

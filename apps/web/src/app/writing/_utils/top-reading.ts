import { CompetitorRunSchema, CreateJobResponseSchema, JobStatusSchema } from "@seo/shared";
import { z } from "zod";
import { BeHttpError, callBe } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";

const WorkspaceSchema = z.object({ run: CompetitorRunSchema });
const EVERY_MS = 3000;
const NextSchema = z.object({ nextJobId: z.string() });
const RUNNING = ["queued", "serp_loading", "sitemap_loading", "domain_loading", "crawling", "analyzing"];

/**
 * Reads the pages that rank for a keyword, and foreign pages about it, in full. Gives the competitor run the article is written from.
 * `active()` turns false when the page is left: the reading goes on at the server, but nobody waits for it, so the answer is null.
 */
export async function readTopPages(keyword: string, onStep: (label: string) => void, active: () => boolean): Promise<number | null> {
  const run = await callBe(CompetitorRunSchema, "competitors/runs/direct", jsonBody("POST", { query: keyword, mode: "keyword" }));
  let { jobId } = await callBe(CreateJobResponseSchema, `competitors/runs/${run.id}/serp`, jsonBody("POST", {}));
  while (active()) {
    await new Promise((resolve) => setTimeout(resolve, EVERY_MS));
    if (!active()) return null;
    let gone = false;
    let next: string | undefined;
    try {
      const job = await callBe(JobStatusSchema, `jobs/${encodeURIComponent(jobId)}`);
      if (job.state === "failed") throw new ReadingFailed(job.error);
      if (job.label) onStep(job.label);
      if (job.state !== "completed") continue;
      next = NextSchema.safeParse(job.result).data?.nextJobId;
    } catch (cause) {
      if (cause instanceof ReadingFailed) throw cause;
      if (!(cause instanceof BeHttpError && cause.status === 404)) continue; // network trouble: look again
      gone = true; // the queue forgot the job: the run itself tells how it ended
    }
    const fresh = await callBe(WorkspaceSchema, `competitors/runs/${run.id}/workspace`).catch(() => null);
    if (!fresh) continue;
    if (fresh.run.status === "failed") throw new ReadingFailed(fresh.run.error);
    if (!RUNNING.includes(fresh.run.status)) return run.id;
    if (next) jobId = next; // the search is one job, reading the pages is the next
    else if (gone) throw new ReadingFailed(null);
  }
  return null;
}

class ReadingFailed extends Error {
  constructor(why: string | null | undefined) {
    super(`Chưa đọc được bài top${why ? `: ${why}` : ""}. Bấm lại để thử, hoặc tắt "Đọc bài top" để lập dàn ý ngay.`);
  }
}

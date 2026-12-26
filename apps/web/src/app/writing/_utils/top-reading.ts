import {
  type CompetitorReading, suggestSpelling, CandidateListSchema, CompetitorReadingSchema, CompetitorRunSchema, CompetitorRunsResponseSchema, CreateJobResponseSchema, effective, JobStatusSchema,
} from "@seo/shared";
import { z } from "zod";
import { BeHttpError, callBe } from "@/lib/be-client";
import { jsonBody } from "@/lib/use-load";
import { mergeUniqueKeywords, topCandidates } from "../../pipeline/_utils/keywords";
import { suggestedWords } from "../../pipeline/_utils/jobs";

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

/** Rankings move slowly: a reading this recent still tells what the top pages say. */
const REUSE_DAYS = 30;
const ReadingSchema = CompetitorReadingSchema.nullable();
const sameKeyword = (a: string, b: string) => {
  const plain = (text: string) => text.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return plain(a) === plain(b);
};

export type PastReading = { runId: number; readAt: string };

/** The newest finished reading of exactly this keyword; null when there is none, or it cannot be looked up. */
export async function findPastReading(keyword: string, now = Date.now()): Promise<PastReading | null> {
  try {
    const { items } = await callBe(CompetitorRunsResponseSchema, `competitors/runs?limit=20&offset=0&q=${encodeURIComponent(keyword.trim())}`);
    const usable = items.filter((run) => run.researchMode === "keyword" && (run.status === "done" || run.status === "partial")
      && sameKeyword(run.focusKeyword, keyword) && now - Date.parse(run.createdAt) < REUSE_DAYS * 86_400_000);
    for (const run of usable.slice(0, 3)) {
      const reading = await callBe(ReadingSchema, `competitors/runs/${run.id}/reading`);
      // Readings from before the search for new findings lack them, so those pages are read again.
      if (reading?.synthesis?.updates) return { runId: run.id, readAt: run.createdAt };
    }
  } catch {
    // Without the answer the pages are simply read again.
  }
  return null;
}

/** The keyword without its typing errors, judged by how the Vietnamese top pages write it; the same keyword when nothing is wrong. */
export function spelledLikeTopPages(keyword: string, reading: CompetitorReading | null): string {
  const pages = (reading?.sources ?? []).filter((source) => source.origin === "vn" && source.points.length > 0);
  return suggestSpelling(keyword, pages.map((page) => [page.title, ...page.points].join(" . "))) ?? keyword;
}

/** What the top pages say about the article itself: how its keyword is spelled, how long it should be and which other keywords it should answer. */
export async function planFromReading(runId: number, typed: string, ownSecondary: string[], pageType = "blog", frame?: string): Promise<{ keyword: string; words: number; secondary: string[] }> {
  const [reading, candidates] = await Promise.all([
    callBe(ReadingSchema, `competitors/runs/${runId}/reading`).catch(() => null),
    callBe(CandidateListSchema, `competitors/runs/${runId}/candidates?limit=200&offset=0`).catch(() => null),
  ]);
  const keyword = spelledLikeTopPages(typed, reading);
  // A mistyped keyword was searched as typed, so it comes back as a candidate.
  const candidatesFound = topCandidates(keyword, candidates?.items ?? [], reading).map((item) => effective(item.keyword)).filter((found) => !sameKeyword(found, typed));
  const found = candidatesFound.length > 0 ? candidatesFound : (reading?.relatedKeywords ?? []).filter((related) => !sameKeyword(related, typed));
  return { keyword, words: suggestedWords(reading, keyword, pageType, frame), secondary: mergeUniqueKeywords(keyword, [ownSecondary, found]) };
}

class ReadingFailed extends Error {
  constructor(why: string | null | undefined) {
    super(`Chưa đọc được bài top${why ? `: ${why}` : ""}. Bấm lại để thử, hoặc tắt "Đọc bài top" để lập dàn ý ngay.`);
  }
}

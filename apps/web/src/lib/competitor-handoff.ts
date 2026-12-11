// Hands one keyword cluster or keyword to competitor research: create the run, then fetch its top Google pages.
import { CompetitorRunSchema, CreateJobResponseSchema } from "@seo/shared";
import { callBe } from "./be-client";
import { jsonBody } from "./use-load";

export const competitorLink = (runId: number, jobId?: string) => `/competitors?run=${runId}${jobId ? `&job=${encodeURIComponent(jobId)}` : ""}`;

export async function startFromCluster(clusterId: number) {
  const run = await callBe(CompetitorRunSchema, "competitors/runs", jsonBody("POST", { clusterId }));
  const job = await callBe(CreateJobResponseSchema, `competitors/runs/${run.id}/serp`, jsonBody("POST", {}));
  return { runId: run.id, jobId: job.jobId };
}

export async function startFromKeyword(text: string) {
  const run = await callBe(CompetitorRunSchema, "competitors/runs/direct", jsonBody("POST", { query: text, mode: "keyword" }));
  const job = await callBe(CreateJobResponseSchema, `competitors/runs/${run.id}/serp`, jsonBody("POST", {}));
  return { runId: run.id, jobId: job.jobId };
}

/** One article's words: the focus word and the secondary words picked with it. */
export async function startFromKeywords(focus: string, secondary: string[]) {
  const run = await callBe(CompetitorRunSchema, "competitors/runs/direct", jsonBody("POST", { query: focus, mode: "keyword", secondaryKeywords: secondary }));
  const job = await callBe(CreateJobResponseSchema, `competitors/runs/${run.id}/serp`, jsonBody("POST", {}));
  return { runId: run.id, jobId: job.jobId };
}

/** Letters without accent, đ as d, lower case and single spaces, for matching a word to a run. */
const normKey = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** The run already made from this exact keyword, so the button opens it instead of paying for a second one. */
export function keywordRunId(runs: { id: number; researchMode: string; focusKeyword: string }[], text: string): number | undefined {
  const wanted = normKey(text);
  return runs.find((r) => r.researchMode === "keyword" && normKey(r.focusKeyword) === wanted)?.id;
}

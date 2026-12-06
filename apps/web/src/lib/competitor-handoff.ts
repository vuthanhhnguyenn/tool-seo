// Hands one keyword cluster to competitor research: create the run, then fetch its top Google pages.
import { CompetitorRunSchema, CreateJobResponseSchema } from "@seo/shared";
import { callBe } from "./be-client";
import { jsonBody } from "./use-load";

export const competitorLink = (runId: number, jobId?: string) => `/competitors?run=${runId}${jobId ? `&job=${encodeURIComponent(jobId)}` : ""}`;

export async function startFromCluster(clusterId: number) {
  const run = await callBe(CompetitorRunSchema, "competitors/runs", jsonBody("POST", { clusterId }));
  const job = await callBe(CreateJobResponseSchema, `competitors/runs/${run.id}/serp`, jsonBody("POST", {}));
  return { runId: run.id, jobId: job.jobId };
}

import { z } from "zod";

export const JobStateSchema = z.enum([
  "waiting",
  "active",
  "completed",
  "failed",
  "delayed",
  "unknown",
]);

export const JobStatusSchema = z.object({
  id: z.string(),
  name: z.string(),
  state: JobStateSchema,
  progress: z.number().min(0).max(100),
  /** What the job is doing right now. */
  label: z.string().optional(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

export type JobStatus = z.infer<typeof JobStatusSchema>;

export const CreateJobResponseSchema = z.object({
  jobId: z.string(),
});

export type CreateJobResponse = z.infer<typeof CreateJobResponseSchema>;

export const ErrorResponseSchema = z.object({
  code: z.string(),
  message: z.string(),
});

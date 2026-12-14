import type { Job } from 'bullmq';

export const QUEUE_NAMES = [
  'demo',
  'catalog',
  'research',
  'competitor',
] as const;
export type QueueName = (typeof QUEUE_NAMES)[number];

export const DEMO_QUEUE: QueueName = 'demo';
export const CATALOG_QUEUE: QueueName = 'catalog';
export const RESEARCH_QUEUE: QueueName = 'research';
export const COMPETITOR_QUEUE: QueueName = 'competitor';
export const WRITING_QUEUE = 'writing';
export const WRITING_BATCH_QUEUE = 'WRITING_BATCH_QUEUE';

export const JOB_QUEUES = 'JOB_QUEUES';

export const DEFAULT_JOB_OPTIONS = {
  removeOnComplete: { age: 86400 },
  removeOnFail: { age: 604800 },
} as const;

export type DemoJobData = {
  startedBy: string;
};

export type DemoJobResult = {
  runId: number;
  finishedAt: string;
};

export type StatusJob = Pick<
  Job,
  'getState' | 'progress' | 'returnvalue' | 'failedReason'
>;

export type StatusQueue = {
  getJob(id: string): Promise<StatusJob | undefined>;
};

export type JobQueues = Record<QueueName, StatusQueue>;

export type WritingBatchQueueData = {
  workId: string;
  attempt: number;
  phase: 'stage' | 'commit';
};

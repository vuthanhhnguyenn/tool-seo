import type { Queue } from 'bullmq';
import { LostRunWatch } from '../../core/jobs/lost-run-watch';
import type { ResearchJob } from './research.processor';
import type { ResearchRepo } from './research.repo';

const LOST =
  'Lượt chạy bị ngắt giữa chừng. Bấm Chạy tiếp, các từ khóa đã có vẫn giữ nguyên.';

export const watchResearch = (
  queue: Pick<Queue<ResearchJob>, 'getJobs'>,
  repo: ResearchRepo,
  silentMs?: number,
) =>
  new LostRunWatch<ResearchJob>(
    queue,
    [
      {
        silent: (before) => repo.silentRuns(before),
        holds: (data, id) => data.runId === id && data.step !== 'locations',
        close: (id, before) => repo.closeSilent(id, before, LOST),
      },
    ],
    silentMs,
  );

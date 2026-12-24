import type { Queue } from 'bullmq';
import { LostRunWatch } from '../../core/jobs/lost-run-watch';
import type { CompetitorJob } from './competitor.processor';
import type { CompetitorRepo } from './competitor.repo';

const LOST = 'Lượt chạy bị ngắt giữa chừng. Hãy bấm Chạy lại.';
const LOST_REVIEW = 'Lượt đánh giá bị ngắt giữa chừng. Hãy đánh giá lại.';

export const watchCompetitors = (
  queue: Pick<Queue<CompetitorJob>, 'getJobs'>,
  repo: CompetitorRepo,
  silentMs?: number,
) =>
  new LostRunWatch<CompetitorJob>(
    queue,
    [
      {
        silent: (before) => repo.silentRuns(before),
        holds: (data, id) =>
          data.runId === id &&
          data.step !== 'review' &&
          data.step !== 'outline',
        close: (id, before) => repo.closeSilentRun(id, before, LOST),
      },
      {
        silent: (before) => repo.silentRounds(before),
        holds: (data, id) => data.step === 'review' && data.roundId === id,
        close: (id, before) => repo.closeSilentRound(id, before, LOST_REVIEW),
      },
    ],
    silentMs,
  );

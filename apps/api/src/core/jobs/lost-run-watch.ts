// Closes runs that say they are busy while no job works on them, so none stays "running" for ever.
import { Logger } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';

const CHECK_MS = 30_000;
/** Jobs write a sign of life every 20 seconds. Runs of another server on the same database show up through it. */
const SILENT_MS = 3 * 60_000;

export type WatchedRuns<Data> = {
  /** Busy runs without a sign of life since `before`. */
  silent: (before: string) => Promise<number[]>;
  /** Whether this job works on that run. */
  holds: (data: Data, id: number) => boolean;
  /** Must do nothing when the run showed life after `before`. */
  close: (id: number, before: string) => Promise<unknown>;
};

export class LostRunWatch<Data> {
  private readonly log = new Logger(LostRunWatch.name);
  private timer?: NodeJS.Timeout;
  private checking = false;

  constructor(
    private readonly queue: Pick<Queue<Data>, 'getJobs'>,
    private readonly kinds: WatchedRuns<Data>[],
    private readonly silentMs = SILENT_MS,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.check(), CHECK_MS);
    this.timer.unref();
    void this.check();
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async check(): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      const before = new Date(Date.now() - this.silentMs).toISOString();
      for (const kind of this.kinds) {
        const ids = await kind.silent(before);
        if (ids.length === 0) continue;
        // A run waiting behind others is silent too, but its job is still in the queue.
        const jobs = (await this.queue.getJobs([
          'active',
          'waiting',
          'delayed',
          'prioritized',
        ])) as (Job<Data> | undefined)[];
        for (const id of ids) {
          if (jobs.some((job) => job && kind.holds(job.data, id))) continue;
          await kind.close(id, before);
          this.log.warn(`Đã đóng lượt ${id}: không còn tác vụ nào chạy nó`);
        }
      }
    } catch (error) {
      this.log.warn(
        `Chưa kiểm tra được lượt bị kẹt: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      this.checking = false;
    }
  }
}

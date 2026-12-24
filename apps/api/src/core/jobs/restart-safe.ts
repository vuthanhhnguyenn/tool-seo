// Long jobs on a server that restarts: signs of life while a job works, and a way back to the queue when the server stops.
import { DelayedError, type Job } from 'bullmq';

/** A job this long is hanging, and it would hold up every job behind it. */
const LIMIT_MS = 45 * 60_000;
const BEAT_MS = 20_000;
/** Render kills a server 30 seconds after asking it to stop: a job may use the first part to finish. */
const GRACE_MS = 10_000;
/** Longer than the rest of those 30 seconds, so the old server is gone before another one starts the job. */
const RESUME_DELAY_MS = 25_000;
/** Render puts a free server to sleep after 15 minutes without a request, also when a job is going on. */
const AWAKE_MS = 5 * 60_000;

export const RESTARTED = 'Máy chủ vừa khởi động lại, tự chạy tiếp sau ít giây';

export type Stopping = {
  /** The server was asked to stop. */
  asked(): boolean;
  /** Resolves when the time to finish is over. */
  over: Promise<void>;
};

let stopping: Stopping | undefined;

/** Listens from the first job on, so scripts that only import this file keep the default signals. */
function serverStopping(): Stopping {
  if (stopping) return stopping;
  let asked = false;
  const over = new Promise<void>((resolve) => {
    for (const signal of ['SIGTERM', 'SIGINT'] as const)
      process.once(signal, () => {
        asked = true;
        setTimeout(resolve, GRACE_MS);
      });
  });
  stopping = { asked: () => asked, over };
  return stopping;
}

type Work<T> = {
  work: () => Promise<T>;
  /** Writes the sign of life the lost run watch looks for. */
  beat: () => Promise<unknown>;
  /** The job ended with an error of its own. */
  fail: (message: string) => Promise<unknown>;
  /** The server stops; another one takes the job over. */
  paused?: () => Promise<unknown>;
};

/** Runs a job so that a restart moves it to the next server instead of losing or failing it. */
export async function runRestartSafe<T>(
  job: Pick<Job, 'moveToDelayed'>,
  token: string | undefined,
  { work, beat, fail, paused }: Work<T>,
  stop: Stopping = serverStopping(),
  limitMs = LIMIT_MS,
): Promise<T> {
  const sign = () => void beat().catch(() => undefined);
  sign();
  const beats = setInterval(sign, BEAT_MS);
  const awake = setInterval(stayAwake, AWAKE_MS);
  let limit: NodeJS.Timeout | undefined;
  const cut = new Error('Máy chủ đang dừng');
  try {
    return await Promise.race([
      work(),
      stop.over.then(() => Promise.reject(cut)),
      new Promise<never>((_resolve, reject) => {
        limit = setTimeout(
          () =>
            reject(
              new Error(
                `Chạy quá ${Math.round(limitMs / 60_000)} phút chưa xong nên đã dừng. Hãy chạy lại.`,
              ),
            ),
          limitMs,
        );
      }),
    ]);
  } catch (error) {
    // While the server stops, its AI programs and connections end too: such an error says nothing about the job.
    if (error === cut || stop.asked()) {
      await paused?.().catch(() => undefined);
      await job.moveToDelayed(Date.now() + RESUME_DELAY_MS, token);
      throw new DelayedError();
    }
    await fail(error instanceof Error ? error.message : String(error));
    throw error;
  } finally {
    clearInterval(beats);
    clearInterval(awake);
    clearTimeout(limit);
  }
}

function stayAwake(): void {
  const url = process.env.RENDER_EXTERNAL_URL;
  if (url)
    void fetch(`${url}/health`, { signal: AbortSignal.timeout(20_000) }).catch(
      () => undefined,
    );
}

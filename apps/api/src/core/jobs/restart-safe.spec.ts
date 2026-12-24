import { DelayedError } from 'bullmq';
import { runRestartSafe, type Stopping } from './restart-safe';

const never = new Promise<never>(() => undefined);

function world(stop: Partial<Stopping> = {}) {
  const job = { moveToDelayed: jest.fn().mockResolvedValue(undefined) };
  const beat = jest.fn().mockResolvedValue(undefined);
  const fail = jest.fn().mockResolvedValue(undefined);
  const paused = jest.fn().mockResolvedValue(undefined);
  const stopping: Stopping = { asked: () => false, over: never, ...stop };
  const run = (work: () => Promise<string>, limitMs?: number) =>
    runRestartSafe(
      job,
      'token',
      { work, beat, fail, paused },
      stopping,
      limitMs,
    );
  return { job, beat, fail, paused, run };
}

describe('runRestartSafe', () => {
  it('returns the result and gives a sign of life at once', async () => {
    const w = world();
    await expect(w.run(() => Promise.resolve('ok'))).resolves.toBe('ok');
    expect(w.beat).toHaveBeenCalledTimes(1);
    expect(w.fail).not.toHaveBeenCalled();
  });

  it('fails the run when the job itself fails', async () => {
    const w = world();
    await expect(
      w.run(() => Promise.reject(new Error('AI hỏng'))),
    ).rejects.toThrow('AI hỏng');
    expect(w.fail).toHaveBeenCalledWith('AI hỏng');
    expect(w.job.moveToDelayed).not.toHaveBeenCalled();
  });

  it('hands a job that is still going back to the queue when the server stops', async () => {
    const w = world({ asked: () => true, over: Promise.resolve() });
    await expect(w.run(() => never)).rejects.toBeInstanceOf(DelayedError);
    expect(w.job.moveToDelayed).toHaveBeenCalledWith(
      expect.any(Number),
      'token',
    );
    expect(w.paused).toHaveBeenCalled();
    expect(w.fail).not.toHaveBeenCalled();
  });

  it('does not blame the run for an error caused by the stopping server', async () => {
    const w = world({ asked: () => true });
    await expect(
      w.run(() => Promise.reject(new Error('Claude bị tắt'))),
    ).rejects.toBeInstanceOf(DelayedError);
    expect(w.fail).not.toHaveBeenCalled();
  });

  it('gives up on a job that hangs, so the ones behind it get their turn', async () => {
    const w = world();
    await expect(w.run(() => never, 5)).rejects.toThrow('chưa xong');
    expect(w.fail).toHaveBeenCalledWith(expect.stringContaining('chưa xong'));
  });
});

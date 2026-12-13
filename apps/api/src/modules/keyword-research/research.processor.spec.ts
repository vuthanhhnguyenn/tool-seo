import type { Job } from 'bullmq';
import { ResearchProcessor, type ResearchJob } from './research.processor';

jest.mock('@nestjs/bullmq', () => ({
  Processor: () => (target: unknown) => target,
  OnWorkerEvent: () => () => undefined,
  WorkerHost: class {},
}));

function job(data: ResearchJob): Job<ResearchJob> {
  return { data, updateProgress: jest.fn() } as never;
}

describe('ResearchProcessor locations step', () => {
  function world(gather: jest.Mock) {
    const repo = { setStatus: jest.fn() };
    const locator = { gather };
    const processor = new ResearchProcessor(
      repo as never,
      {} as never,
      {} as never,
      {} as never,
      locator as never,
    );
    return { repo, processor };
  }

  it('does not mark the run failed when gathering throws', async () => {
    const gather = jest.fn().mockRejectedValue(new Error('AI hỏng'));
    const { repo, processor } = world(gather);

    await expect(
      processor.process(job({ runId: 1, step: 'locations' })),
    ).rejects.toThrow('AI hỏng');

    expect(repo.setStatus).not.toHaveBeenCalled();
    expect(gather).toHaveBeenCalledWith(1, expect.any(Function));
  });

  it('gathers locations and reports full progress', async () => {
    const updateProgress = jest.fn().mockResolvedValue(undefined);
    const gather = jest.fn(
      async (_runId: number, progress?: (p: number) => unknown) => {
        await progress?.(50);
      },
    );
    const { processor } = world(gather);

    await expect(
      processor.process({
        data: { runId: 1, step: 'locations' },
        updateProgress,
      } as never),
    ).resolves.toEqual({ runId: 1 });

    expect(updateProgress).toHaveBeenCalledWith(100);
  });
});

describe('ResearchProcessor cluster step', () => {
  it('groups with the AI and ends the run as done', async () => {
    const repo = { setStatus: jest.fn(), progress: jest.fn() };
    const grouper = { group: jest.fn() };
    const processor = new ResearchProcessor(
      repo as never,
      {} as never,
      {} as never,
      grouper as never,
      {} as never,
    );
    await processor.process(job({ runId: 7, step: 'cluster' }));
    expect(grouper.group).toHaveBeenCalledWith(7);
    expect(repo.setStatus).toHaveBeenCalledWith(7, 'done');
  });
});

describe('ResearchProcessor assign step', () => {
  it('places loose words without regrouping and ends the run as done', async () => {
    const repo = { setStatus: jest.fn(), progress: jest.fn() };
    const grouper = { group: jest.fn(), assign: jest.fn() };
    const processor = new ResearchProcessor(
      repo as never,
      {} as never,
      {} as never,
      grouper as never,
      {} as never,
    );
    await processor.process(job({ runId: 7, step: 'assign' }));
    expect(grouper.assign).toHaveBeenCalledWith(7);
    expect(grouper.group).not.toHaveBeenCalled();
    expect(repo.setStatus).toHaveBeenCalledWith(7, 'done');
  });
});

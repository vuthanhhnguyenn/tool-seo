import { memoryRepo } from './testing';

jest.mock('@nestjs/bullmq', () => ({
  InjectQueue: () => () => undefined,
}));

import { ResearchController } from './research.controller';

describe('ResearchRepo.findSimilarRun', () => {
  it('matches seeds regardless of order, accents, and case', async () => {
    const { repo } = await memoryRepo();
    const id = await repo.createRun(
      ['Thùng carton', 'Hộp giấy'],
      36,
      false,
      'u',
    );
    await repo.setStatus(id, 'done');

    await expect(
      repo.findSimilarRun(
        ['hop GIAY', 'thung carton'],
        36,
        '2000-01-01T00:00:00.000Z',
      ),
    ).resolves.toEqual({ id, createdAt: (await repo.run(id))!.createdAt });
  });

  it('does not match another group or a run older than the cutoff', async () => {
    const { repo, db } = await memoryRepo();
    const id = await repo.createRun(['thùng carton'], 36, false, 'u');
    await repo.setStatus(id, 'done');
    await db
      .collection<{ _id: number; createdAt: string }>('research_runs')
      .updateOne(
        { _id: id },
        { $set: { createdAt: '2020-01-01T00:00:00.000Z' } },
      );

    await expect(
      repo.findSimilarRun(['thung carton'], 99, '2000-01-01T00:00:00.000Z'),
    ).resolves.toBeUndefined();
    await expect(
      repo.findSimilarRun(['thung carton'], 36, '2021-01-01T00:00:00.000Z'),
    ).resolves.toBeUndefined();
  });
});

describe('ResearchController.create similar-run guard', () => {
  const body = { seeds: ['thùng carton'], groupId: 36, auto: false };

  function controller(repo: {
    findSimilarRun: jest.Mock;
    createRun: jest.Mock;
  }) {
    return new ResearchController(
      repo as never,
      {} as never,
      {} as never,
      { add: jest.fn() } as never,
    );
  }

  it('returns the similar run without creating or enqueueing', async () => {
    const repo = {
      findSimilarRun: jest.fn().mockResolvedValue({
        id: 7,
        createdAt: '2026-12-01T00:00:00.000Z',
      }),
      createRun: jest.fn(),
    };
    const result = await controller(repo).create(body, 'u');
    expect(result).toEqual({
      similarRunId: 7,
      similarCreatedAt: '2026-12-01T00:00:00.000Z',
    });
    expect(repo.createRun).not.toHaveBeenCalled();
  });

  it('creates and enqueues when force is true', async () => {
    const queue = { add: jest.fn().mockResolvedValue(undefined) };
    const repo = {
      findSimilarRun: jest.fn(),
      createRun: jest.fn().mockResolvedValue(8),
    };
    const c = new ResearchController(
      repo as never,
      {} as never,
      {} as never,
      queue as never,
    );
    const result = await c.create({ ...body, force: true }, 'u');
    expect(repo.findSimilarRun).not.toHaveBeenCalled();
    expect(repo.createRun).toHaveBeenCalled();
    expect(result).toEqual(expect.objectContaining({ runId: 8 }));
    expect(queue.add).toHaveBeenCalled();
  });
});

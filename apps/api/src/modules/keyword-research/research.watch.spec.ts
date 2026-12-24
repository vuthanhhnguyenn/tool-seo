import { KEYWORD } from './db/collections';
import type { ResearchJob } from './research.processor';
import { aiValue, NOT_JUDGED } from './research.repo';
import { ResearchService } from './research.service';
import { watchResearch } from './research.watch';
import { memoryRepo } from './testing';

const LONG_AGO = '2026-12-14T04:11:39.786Z';

async function world(jobs: ResearchJob[] = []) {
  const { repo, db } = await memoryRepo();
  const id = await repo.createRun(['hop carton'], 16, false, 'dev');
  await repo.setStatus(id, 'filtering');
  const age = (aliveAt?: string) =>
    db.collection(KEYWORD.runs).updateOne(
      { _id: id as never },
      {
        $set: { createdAt: LONG_AGO, ...(aliveAt && { aliveAt }) },
        ...(!aliveAt && { $unset: { aliveAt: '' } }),
      },
    );
  const queue = {
    getJobs: jest.fn().mockResolvedValue(jobs.map((data) => ({ data }))),
  };
  return { repo, id, age, watch: watchResearch(queue as never, repo) };
}

describe('lost keyword runs', () => {
  it('closes a run no job works on, also one made before signs of life were kept', async () => {
    const w = await world();
    await w.age();
    await w.watch.check();
    expect(await w.repo.run(w.id)).toMatchObject({
      status: 'failed',
      error: expect.stringContaining('Chạy tiếp') as string,
    });
  });

  it('leaves a run alone that waits in the queue', async () => {
    const w = await world([{ runId: 1, step: 'collect' }]);
    await w.age(LONG_AGO);
    await w.watch.check();
    expect((await w.repo.run(w.id))?.status).toBe('filtering');
  });

  it('leaves a run alone that another server works on', async () => {
    const w = await world();
    await w.age(new Date().toISOString());
    await w.watch.check();
    expect((await w.repo.run(w.id))?.status).toBe('filtering');
  });

  it('does not touch a finished run', async () => {
    const w = await world();
    await w.repo.setStatus(w.id, 'done');
    await w.age(LONG_AGO);
    await w.watch.check();
    expect((await w.repo.run(w.id))?.status).toBe('done');
  });
});

describe('resuming a failed run', () => {
  it('goes on from what the run holds and asks again about unjudged words', async () => {
    const { repo, id } = await world();
    const service = new ResearchService(repo);
    await expect(service.prepareResume(id)).rejects.toThrow('lượt bị lỗi');

    await repo.setStatus(id, 'failed', 'x');
    expect(await service.prepareResume(id)).toBe('collect');
    expect(await repo.run(id)).toMatchObject({
      status: 'collecting',
      error: null,
    });

    await repo.addKeywords(id, [
      { text: 'hop carton', source: 'seed' },
      { text: 'hộp carton 3 lớp', source: 'suggest' },
    ]);
    const [kept, open] = await repo.keywords(id);
    await repo.updateKeyword(kept.id, { status: aiValue('keep' as const) });
    await repo.updateKeyword(open.id, {
      status: aiValue('review' as const, NOT_JUDGED),
      reason: NOT_JUDGED,
    });
    await repo.setStatus(id, 'failed', 'x');
    expect(await service.prepareResume(id)).toBe('filter');
    expect((await repo.keywords(id)).map((k) => k.status.ai)).toEqual([
      'keep',
      'new',
    ]);
  });
});

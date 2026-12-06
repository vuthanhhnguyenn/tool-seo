import type { VolumeStore } from '../../core/search/volume';
import { aiValue } from './research.repo';
import { memoryRepo } from './testing';
import { VolumeService } from './volume.service';

async function world() {
  const { repo } = await memoryRepo();
  const run = await repo.createRun(['hộp carton'], 36, false, 'u');
  await repo.addKeywords(run, [
    { text: 'Hộp carton', source: 'seed' },
    { text: 'hộp lạ', source: 'ai' },
    { text: 'bị loại', source: 'ai' },
    { text: 'giá hộp (rẻ)?', source: 'ai' },
  ]);
  const dropped = (await repo.keywords(run))[2];
  await repo.updateKeyword(dropped.id, { status: aiValue('drop' as const) });
  const saved = new Map<string, { volume: number | null; fetchedAt: string }>();
  const store: VolumeStore = {
    read: (k) => Promise.resolve(saved.get(k)),
    write: (k, v) => {
      saved.set(k, v);
      return Promise.resolve();
    },
  };
  const volumes = jest.fn().mockResolvedValue({
    cost: 0.09,
    volumes: new Map([['hộp carton', 5400]]),
  });
  return {
    repo,
    run,
    volumes,
    service: new VolumeService(repo, { volumes }, store),
  };
}

describe('VolumeService', () => {
  it('asks once for the keywords that are not dropped and fills them in', async () => {
    const w = await world();
    const r = await w.service.fetch(w.run);
    expect(w.volumes).toHaveBeenCalledWith(['hộp carton', 'hộp lạ']);
    expect(r).toEqual({ matched: 1, asked: 2, skipped: 1, cost: 0.09 });
    expect((await w.repo.keywords(w.run))[0].volume).toBe(5400);
  });

  it('never pays twice, even for keywords Google had no number for', async () => {
    const w = await world();
    await w.service.fetch(w.run);
    const again = await w.service.fetch(w.run);
    expect(w.volumes).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ matched: 0, asked: 0, skipped: 1, cost: 0 });
  });

  it('reuses a saved number in another run', async () => {
    const w = await world();
    await w.service.fetch(w.run);
    const other = await w.repo.createRun(['x'], 36, false, 'u');
    await w.repo.addKeywords(other, [{ text: 'hộp carton', source: 'ai' }]);
    expect((await w.service.fetch(other)).matched).toBe(1);
    expect(w.volumes).toHaveBeenCalledTimes(1);
  });
});

import type { VolumeStore } from '../../core/search/volume';
import { aiValue } from './research.repo';
import { memoryRepo } from './testing';
import { VolumeService } from './volume.service';

function world() {
  const repo = memoryRepo();
  const run = repo.createRun(['hộp carton'], 36, false, 'u');
  repo.addKeywords(run, [
    { text: 'Hộp carton', source: 'seed' },
    { text: 'hộp lạ', source: 'ai' },
    { text: 'bị loại', source: 'ai' },
    { text: 'giá hộp (rẻ)?', source: 'ai' },
  ]);
  const dropped = repo.keywords(run)[2];
  repo.updateKeyword(dropped.id, { status: aiValue('drop' as const) });
  const saved = new Map<string, { volume: number | null; fetchedAt: string }>();
  const store: VolumeStore = {
    read: (k) => saved.get(k),
    write: (k, v) => void saved.set(k, v),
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
    const w = world();
    const r = await w.service.fetch(w.run);
    expect(w.volumes).toHaveBeenCalledWith(['hộp carton', 'hộp lạ']);
    expect(r).toEqual({ matched: 1, asked: 2, skipped: 1, cost: 0.09 });
    expect(w.repo.keywords(w.run)[0].volume).toBe(5400);
  });

  it('never pays twice, even for keywords Google had no number for', async () => {
    const w = world();
    await w.service.fetch(w.run);
    const again = await w.service.fetch(w.run);
    expect(w.volumes).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ matched: 0, asked: 0, skipped: 1, cost: 0 });
  });

  it('reuses a saved number in another run', async () => {
    const w = world();
    await w.service.fetch(w.run);
    const other = w.repo.createRun(['x'], 36, false, 'u');
    w.repo.addKeywords(other, [{ text: 'hộp carton', source: 'ai' }]);
    expect((await w.service.fetch(other)).matched).toBe(1);
    expect(w.volumes).toHaveBeenCalledTimes(1);
  });
});

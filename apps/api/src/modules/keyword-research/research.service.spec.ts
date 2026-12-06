import { effective } from '@seo/shared';
import { aiValue } from './research.repo';
import { ResearchService } from './research.service';
import { memoryRepo } from './testing';

async function world() {
  const { repo } = await memoryRepo();
  const run = await repo.createRun(['a'], 36, false, 'u');
  await repo.addKeywords(run, [
    { text: 'chính', source: 'seed' },
    { text: 'phụ ít', source: 'ai' },
    { text: 'phụ nhiều', source: 'ai' },
    { text: 'cụm khác', source: 'ai' },
  ]);
  const [head, low, high, other] = await repo.keywords(run);
  await repo.updateKeyword(low.id, { volume: 10 });
  await repo.updateKeyword(high.id, { volume: 900 });
  const cluster = (headId: number) =>
    repo.addCluster(run, {
      name: aiValue('x'),
      headKeywordId: aiValue(headId),
      intent: aiValue(null),
      reason: '',
      evidence: [],
      ownPosition: null,
      flagged: false,
    });
  const first = await cluster(head.id);
  const second = await cluster(other.id);
  for (const k of [head, low, high])
    await repo.updateKeyword(k.id, { clusterId: aiValue(first) });
  await repo.updateKeyword(other.id, { clusterId: aiValue(second) });
  return {
    repo,
    run,
    service: new ResearchService(repo),
    head,
    high,
    low,
    first,
    second,
  };
}

describe('ResearchRepo', () => {
  it('keyword status round-trips as an object', async () => {
    const { repo } = await memoryRepo();
    const run = await repo.createRun(['a'], 36, false, 'u');
    await repo.addKeywords(run, [{ text: 'a', source: 'seed' }]);
    const [k] = await repo.keywords(run);

    expect(typeof (await repo.keyword(k.id))!.status).toBe('object');
    expect((await repo.keyword(k.id))!.status.ai).toBe('new');
  });

  it('progress never goes down', async () => {
    const { repo } = await memoryRepo();
    const run = await repo.createRun(['a'], 36, false, 'u');

    await repo.progress(run, 60, 'Đang lọc');
    await repo.progress(run, 20, 'Đang lọc lại');

    expect((await repo.run(run))!.progress).toBe(60);
  });

  it('addKeywords assigns increasing numeric ids', async () => {
    const { repo } = await memoryRepo();
    const run = await repo.createRun(['a'], 36, false, 'u');
    await repo.addKeywords(run, [
      { text: 'a', source: 'seed' },
      { text: 'b', source: 'ai' },
      { text: 'c', source: 'ai' },
    ]);

    expect((await repo.keywords(run)).map((k) => k.id)).toEqual([1, 2, 3]);
  });
});

describe('ResearchService.editKeyword', () => {
  it('gives the old cluster a new head when its head moves away', async () => {
    const w = await world();
    await w.service.editKeyword(w.head.id, { clusterId: w.second }, 'u');
    expect(effective((await w.repo.cluster(w.first))!.headKeywordId)).toBe(
      w.high.id,
    );
  });

  it('leaves the head alone when another keyword moves', async () => {
    const w = await world();
    await w.service.editKeyword(w.low.id, { clusterId: w.second }, 'u');
    expect(effective((await w.repo.cluster(w.first))!.headKeywordId)).toBe(
      w.head.id,
    );
  });
});

describe('ResearchService.prepareRerun', () => {
  it('restarts progress before rerunning filter or cluster', async () => {
    for (const step of ['filter', 'cluster'] as const) {
      const w = await world();
      await w.repo.progress(w.run, 100, 'Xong pha truoc');
      await w.service.prepareRerun(w.run, step, true);
      expect((await w.repo.run(w.run))!.progress).toBe(0);
    }
  });
});

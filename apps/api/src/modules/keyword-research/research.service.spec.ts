import { effective } from '@seo/shared';
import { aiValue } from './research.repo';
import { ResearchService } from './research.service';
import { memoryRepo } from './testing';

function world() {
  const repo = memoryRepo();
  const run = repo.createRun(['a'], 36, false, 'u');
  repo.addKeywords(run, [
    { text: 'chính', source: 'seed' },
    { text: 'phụ ít', source: 'ai' },
    { text: 'phụ nhiều', source: 'ai' },
    { text: 'cụm khác', source: 'ai' },
  ]);
  const [head, low, high, other] = repo.keywords(run);
  repo.updateKeyword(low.id, { volume: 10 });
  repo.updateKeyword(high.id, { volume: 900 });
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
  const first = cluster(head.id);
  const second = cluster(other.id);
  for (const k of [head, low, high])
    repo.updateKeyword(k.id, { clusterId: aiValue(first) });
  repo.updateKeyword(other.id, { clusterId: aiValue(second) });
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

describe('ResearchService.editKeyword', () => {
  it('gives the old cluster a new head when its head moves away', () => {
    const w = world();
    w.service.editKeyword(w.head.id, { clusterId: w.second }, 'u');
    expect(effective(w.repo.cluster(w.first)!.headKeywordId)).toBe(w.high.id);
  });

  it('leaves the head alone when another keyword moves', () => {
    const w = world();
    w.service.editKeyword(w.low.id, { clusterId: w.second }, 'u');
    expect(effective(w.repo.cluster(w.first)!.headKeywordId)).toBe(w.head.id);
  });
});

describe('ResearchService.prepareRerun', () => {
  it('restarts progress before rerunning filter or cluster', () => {
    for (const step of ['filter', 'cluster'] as const) {
      const w = world();
      w.repo.progress(w.run, 100, 'Xong pha truoc');
      w.service.prepareRerun(w.run, step, true);
      expect(w.repo.run(w.run)?.progress).toBe(0);
    }
  });
});

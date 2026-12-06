// The new flow end to end with a fake AI: group first, check the head, keep the guesses.
import { mongoSerpStore } from '../../core/search/search.module';
import { SerpService } from '../../core/search/serp.service';
import { parseSuggestions } from '../../core/search/suggest.client';
import { ClusterService } from './cluster.service';
import { GroupService } from './group.service';
import { aiValue } from './research.repo';
import { differentSpec } from './rules/group.rules';
import { SerpStepService } from './serp-step.service';
import { fakeCatalog, memoryRepo } from './testing';

describe('suggestions', () => {
  it('reads both answer shapes', () => {
    expect(parseSuggestions(['q', ['A  b', 'c'], [], {}])).toEqual([
      'a b',
      'c',
    ]);
    expect(parseSuggestions([{ phrase: 'x' }])).toEqual(['x']);
  });
});

describe('differentSpec', () => {
  it('separates different sizes only', () => {
    expect(differentSpec('thùng 3 lớp', 'thùng 5 lớp')).toBe(true);
    expect(differentSpec('thùng 3 lớp', 'thùng carton')).toBe(false);
  });
});

describe('group, check, cluster', () => {
  const page = (n: number) => ({
    url: `https://a.com/${n}`,
    title: 't',
    snippet: '',
    position: n,
  });
  const range = (from: number) =>
    Array.from({ length: 10 }, (_, i) => page(from + i));

  it('looks up heads only, merges them on a batch answer and keeps guesses', async () => {
    const { repo, db } = await memoryRepo();
    // "a" and "c" share five pages, so the AI is asked about them.
    const search = jest.fn((q: string) =>
      Promise.resolve({
        results: q === 'a' ? range(1) : range(6),
        creditsLeft: 10,
      }),
    );
    const serp = new SerpService(
      { search, related: jest.fn() },
      mongoSerpStore(db),
    );
    const run = await repo.createRun(['a'], 36, false, 'dev');
    await repo.addKeywords(
      run,
      ['a', 'b', 'c'].map((text) => ({ text, source: 'ai' as const })),
    );
    for (const k of await repo.keywords(run))
      await repo.updateKeyword(k.id, { status: aiValue('keep' as const) });
    const [a, b, c] = await repo.keywords(run);
    const call = jest.fn((o: { task: string }) => {
      if (o.task === 'cl-group')
        return Promise.resolve({
          groups: [[a.id, b.id], [c.id]].map((ids) => ({
            headId: ids[0],
            memberIds: ids,
            name: 'nhóm thử',
            intent: 'commercial',
            reason: 'Cùng hỏi mua thùng carton.',
          })),
          unsure: [],
        });
      if (o.task === 'cl-pair')
        return Promise.resolve({
          answers: [
            {
              pair: 1,
              merge: true,
              reason: 'Trùng 5 trang, đều là trang danh mục.',
            },
          ],
        });
      return Promise.resolve({
        clusters: [
          {
            cluster: 1,
            name: 'thùng carton',
            intent: 'commercial',
            reason: 'Top là trang danh mục.',
            evidence: range(1)
              .slice(0, 3)
              .map((r) => r.url),
          },
        ],
      });
    });
    const ai = { call } as never;
    await new GroupService(repo, ai).group(run);
    await repo.setStatus(run, 'awaiting_budget');
    const step = new SerpStepService(repo, serp);
    expect((await step.quote(run)).need).toBe(2);
    await step.search(run, 30);
    await new ClusterService(repo, serp, fakeCatalog(), ai).cluster(run);

    expect(search).toHaveBeenCalledTimes(2);
    const clusters = await repo.clusters(run);
    expect(clusters).toHaveLength(1);
    expect(clusters[0].name.ai).toBe('thùng carton');
    expect(
      (await repo.keywords(run)).map((k) => [k.clusterId.ai, k.serpState]),
    ).toEqual([
      [clusters[0].id, 'done'],
      [clusters[0].id, 'none'],
      [clusters[0].id, 'done'],
    ]);
  });
});

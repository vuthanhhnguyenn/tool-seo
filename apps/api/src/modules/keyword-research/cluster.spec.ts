import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import {
  type NameInput,
  nameRules,
  type PairInput,
  pairRules,
} from './rules/cluster.rules';
import { SearchError } from '../../core/search/geekflare.client';
import { SerpService } from '../../core/search/serp.service';
import { dbSerpStore } from '../../core/search/search.module';
import {
  clusterKeywords,
  type Item,
  ownPosition,
  pickHead,
  candidatePairs,
} from './cluster';
import { ClusterService } from './cluster.service';
import { aiValue, ResearchRepo } from './research.repo';
import { ResearchService } from './research.service';
import { SerpStepService } from './serp-step.service';
import { fakeCatalog, memoryDb } from './testing';

const cfg = loadRuleConfig();
const u = (...n: number[]) => n.map((x) => `https://a.com/${x}`);
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);
const item = (
  id: number,
  pages: number[],
  volume: number | null = null,
): Item => ({ id, urls: u(...pages), volume, rank: id });
const yes = jest.fn(() => Promise.resolve({ merge: true, reason: 'r' }));
const members = (c: { memberIds: number[] }[]) => c.map((x) => x.memberIds);

describe('clusterKeywords', () => {
  beforeEach(() => yes.mockClear());

  it('joins at 7 shared pages without asking', async () => {
    const c = await clusterKeywords(
      [item(1, range(1, 10)), item(2, [...range(1, 7), 20, 21, 22])],
      yes,
    );
    expect(members(c)).toEqual([[1, 2]]);
    expect(yes).not.toHaveBeenCalled();
  });

  it('splits at 3 shared pages without asking', async () => {
    const c = await clusterKeywords(
      [item(1, range(1, 10)), item(2, [1, 2, 3, ...range(20, 26)])],
      yes,
    );
    expect(members(c)).toEqual([[1], [2]]);
    expect(yes).not.toHaveBeenCalled();
  });

  it('asks between 4 and 6 and follows the answer', async () => {
    const pair = [
      item(1, range(1, 10)),
      item(2, [...range(1, 5), ...range(20, 24)]),
    ];
    expect(members(await clusterKeywords(pair, yes))).toEqual([[1, 2]]);
    expect(yes).toHaveBeenCalledWith(
      expect.objectContaining({ id: 2 }),
      expect.objectContaining({ id: 1 }),
      5,
    );
    const no = () => Promise.resolve({ merge: false, reason: 'khác' });
    expect(members(await clusterKeywords(pair, no))).toEqual([[1], [2]]);
  });

  it('compares with heads only, so clusters do not chain', async () => {
    const a = item(1, range(1, 10));
    const b = item(2, [...range(4, 10), 11, 12, 13]);
    const c = item(3, [...range(8, 13), 14, 15, 16, 17]);
    expect(members(await clusterKeywords([a, b, c], yes))).toEqual([
      [1, 2],
      [3],
    ]);
  });

  it('picks the head with the larger overlap and goes by rank', async () => {
    const heads = [item(1, range(1, 10)), item(2, range(5, 14))];
    const split = () => Promise.resolve({ merge: false, reason: 'x' });
    const c = await clusterKeywords(
      [item(3, [...range(5, 14)]), heads[1], heads[0]].map((x, i) => ({
        ...x,
        rank: [3, 2, 1][i],
      })),
      split,
    );
    expect(members(c)).toEqual([[1], [2, 3]]);
  });
});

describe('pickHead and ownPosition', () => {
  it('takes the highest volume', () => {
    const m = [item(1, [1], 10), item(2, [1], 500)];
    expect(pickHead(m, m[0]).id).toBe(2);
  });
  it('without volume takes the most central member that still covers all', () => {
    const m = [
      item(1, range(1, 10)),
      item(2, [...range(3, 12)]),
      item(3, [...range(5, 14)]),
    ];
    expect(pickHead(m, m[0]).id).toBe(2);
    const far = [m[0], item(4, range(30, 39))];
    expect(pickHead(far, far[0]).id).toBe(1);
  });
  it('finds the company page', () => {
    const r = [
      { url: 'https://x.com', title: '', snippet: '', position: 1 },
      {
        url: 'https://www.hupuna.com/a?srsltid=1',
        title: '',
        snippet: '',
        position: 2,
      },
    ];
    expect(ownPosition(r, 'hupuna.com')).toBe(2);
    expect(ownPosition(r.slice(0, 1), 'hupuna.com')).toBeNull();
  });
});

const pairInput = (e: Partial<PairInput> = {}): PairInput => ({
  shared: 5,
  headUrlCount: 10,
  otherUrlCount: 10,
  merge: true,
  reason: 'Trùng 5 trang, top đều là trang danh mục',
  ...e,
});
const top = u(...range(1, 10));
const nameInput = (e: Partial<NameInput> = {}): NameInput => ({
  name: 'thùng carton ship',
  intent: 'commercial',
  reason: 'Top đa số là trang danh mục',
  evidence: top.slice(0, 3),
  headTop: top,
  headId: 1,
  members: [{ id: 1, volume: null }],
  ...e,
});

describe('cluster rules', () => {
  const pairCases: [string, PairInput, boolean][] = [
    ['CL-01', pairInput(), true],
    [
      'CL-01',
      pairInput({ shared: 8, reason: 'Trùng 8 trang danh mục' }),
      false,
    ],
    ['CL-02', pairInput(), true],
    ['CL-02', pairInput({ reason: 'Nội dung giống nhau' }), false],
    ['CL-06', pairInput(), true],
    ['CL-06', pairInput({ otherUrlCount: 0 }), false],
  ];
  const nameCases: [string, NameInput, boolean][] = [
    ['CL-03', nameInput(), true],
    [
      'CL-03',
      nameInput({
        members: [
          { id: 1, volume: 5 },
          { id: 2, volume: 50 },
        ],
      }),
      false,
    ],
    ['CL-04', nameInput(), true],
    ['CL-04', nameInput({ name: 'một hai ba bốn năm sáu bảy' }), false],
    ['CL-04', nameInput({ intent: 'khác' }), false],
    ['CL-05', nameInput(), true],
    ['CL-05', nameInput({ evidence: [top[0], 'https://la.com'] }), false],
  ];
  it.each(pairCases)('%s pair %# → %s', async (id, i, ok) => {
    const r = await runRules(
      pairRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.passed]).toEqual([id, ok]);
  });
  it.each(nameCases)('%s name %# → %s', async (id, i, ok) => {
    const r = await runRules(
      nameRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.passed]).toEqual([id, ok]);
  });
});

function world(search: jest.Mock, related?: jest.Mock) {
  const db = memoryDb();
  const repo = new ResearchRepo(db);
  const fail = new SearchError('FAILED', 'x');
  const serp = new SerpService(
    { search, related: related ?? jest.fn().mockRejectedValue(fail) },
    dbSerpStore(db),
  );
  const run = repo.createRun(['hạt giống'], 36, false, 'dev');
  const add = (...texts: string[]) => {
    repo.addKeywords(
      run,
      texts.map((text) => ({ text, source: 'ai' as const })),
    );
    for (const k of repo.keywords(run))
      repo.updateKeyword(k.id, { status: aiValue('keep') });
    repo.setStatus(run, 'awaiting_budget');
  };
  const states = () => repo.keywords(run).map((k) => k.serpState);
  return {
    repo,
    serp,
    run,
    add,
    states,
    step: new SerpStepService(repo, serp),
  };
}
const found = (pages: number[]) => ({
  results: u(...pages).map((url, i) => ({
    url,
    title: 't',
    snippet: '',
    position: i + 1,
  })),
  creditsLeft: 100,
});
const good = () => jest.fn().mockResolvedValue(found(range(1, 10)));

describe('SerpStepService', () => {
  it('spends nothing for 0 lookups and refuses more than the cap', async () => {
    const search = good();
    const w = world(search);
    w.add('a');
    await w.step.search(w.run, 0);
    expect(search).not.toHaveBeenCalled();
    w.repo.setStatus(w.run, 'awaiting_budget');
    await expect(w.step.search(w.run, 21)).rejects.toThrow('20');
  });

  it('only runs after the filter is waiting for approval', async () => {
    const w = world(good());
    await expect(w.step.search(w.run, 1)).rejects.toThrow();
  });

  it('skips the slow question lookup when Google Ads ideas are there', async () => {
    const search = good();
    const related = jest.fn();
    const w = world(search, related);
    w.repo.addKeywords(w.run, [{ text: 'từ google ads', source: 'ads' }]);
    w.add('a');
    await w.step.search(w.run, 2);
    expect(related).not.toHaveBeenCalled();
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('counts the seed question try and leaves the rest pending', async () => {
    const search = good();
    const related = jest.fn().mockResolvedValue({
      questions: ['thùng carton là gì'],
      related: [],
      creditsLeft: 90,
    });
    const w = world(search, related);
    w.add('a', 'b', 'c');
    await w.step.search(w.run, 3);
    expect(related).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(2);
    expect(w.states()).toEqual(['done', 'done', 'pending', 'none']);
    expect(w.repo.keywords(w.run)[3]).toMatchObject({ source: 'paa' });
    expect(w.repo.keywords(w.run)[3].status.ai).toBe('review');
  });

  it('does not charge lookups for cached keywords', async () => {
    const search = good();
    const w = world(search);
    await w.serp.get('a');
    search.mockClear();
    w.add('a', 'b');
    // need = keyword b plus the question try for the one seed
    expect(w.step.quote(w.run)).toMatchObject({ need: 2, cached: 1 });
    await w.step.search(w.run, 2);
    expect(search).toHaveBeenCalledTimes(1);
    expect(w.states()).toEqual(['done', 'done']);
  });

  it('queues a failed or thin result and carries on', async () => {
    const search = jest
      .fn()
      .mockRejectedValueOnce(new SearchError('FAILED', 'x'))
      .mockResolvedValueOnce(found([1, 2]))
      .mockResolvedValue(found(range(1, 10)));
    const w = world(search);
    w.add('a', 'b', 'c');
    await w.step.search(w.run, 4);
    expect(w.states()).toEqual(['failed', 'failed', 'done']);
  });

  it('stops when credits run out and keeps what it has', async () => {
    const search = jest
      .fn()
      .mockResolvedValueOnce(found(range(1, 10)))
      .mockRejectedValue(new SearchError('NO_CREDIT', 'hết'));
    const w = world(search);
    w.add('a', 'b', 'c');
    await w.step.search(w.run, 4);
    // Lookups already in flight may also fail; failed lookups cost nothing.
    expect(search.mock.calls.length).toBeLessThanOrEqual(3);
    expect(w.states()).toEqual(['done', 'pending', 'pending']);
    expect(w.repo.run(w.run)?.notes.join(' ')).toContain('hết điểm');
  });
});

describe('ClusterService', () => {
  async function ready(call: jest.Mock) {
    const search = jest.fn((q: string) =>
      Promise.resolve(
        found(q === 'b' ? [...range(1, 5), ...range(20, 24)] : range(1, 10)),
      ),
    );
    const w = world(search);
    w.add('a', 'b', 'c');
    for (const q of ['a', 'b']) await w.serp.get(q);
    const [a, b] = w.repo.keywords(w.run);
    for (const k of [a, b]) w.repo.updateKeyword(k.id, { serpState: 'done' });
    const service = new ClusterService(w.repo, w.serp, fakeCatalog(), {
      call,
    } as never);
    return { ...w, service };
  }
  const bad = jest.fn((o: { task: string }) =>
    Promise.resolve(
      o.task === 'cl-pair'
        ? { merge: true, reason: 'giống' }
        : { name: 'x', intent: 'khac', reason: 'r', evidence: [] },
    ),
  );

  it('does not merge or name on answers that keep failing', async () => {
    const w = await ready(bad);
    await w.service.cluster(w.run);
    const clusters = w.repo.clusters(w.run);
    expect(clusters.map((c) => [c.name.ai, c.intent.ai, c.flagged])).toEqual([
      ['a', null, true],
      ['b', null, true],
    ]);
    expect(w.repo.keywords(w.run)[2].clusterId.ai).toBeNull();
    expect(w.repo.run(w.run)?.status).toBe('done');
  });

  it('ignores marketplaces and social sites when comparing results', async () => {
    const shops = [
      'https://shopee.vn/a',
      'https://shopee.vn/b',
      'https://www.lazada.vn/c',
      'https://tiki.vn/d',
      'https://m.facebook.com/e',
      'https://www.tiktok.com/f',
      'https://www.youtube.com/g',
      'https://sendo.vn/h',
    ];
    const page = (url: string, i: number) => ({
      url,
      title: 't',
      snippet: '',
      position: i + 1,
    });
    const search = jest.fn((q: string) =>
      Promise.resolve({
        results: [...shops, ...u(...(q === 'a' ? [1, 2] : [3, 4]))].map(page),
        creditsLeft: 100,
      }),
    );
    const w = world(search);
    w.add('a', 'b');
    for (const q of ['a', 'b']) await w.serp.get(q);
    for (const k of w.repo.keywords(w.run))
      w.repo.updateKeyword(k.id, { serpState: 'done' });
    const call = jest.fn((o: { task: string }) =>
      Promise.resolve(
        o.task === 'cl-pair'
          ? { merge: true, reason: 'giống' }
          : { name: 'x', intent: 'commercial', reason: 'r', evidence: [] },
      ),
    );
    await new ClusterService(w.repo, w.serp, fakeCatalog(), {
      call,
    } as never).cluster(w.run);
    expect(w.repo.clusters(w.run)).toHaveLength(2);
    expect(call.mock.calls.some(([o]) => o.task === 'cl-pair')).toBe(false);
  });

  it('reports lost edits before a rerun', async () => {
    const w = await ready(bad);
    await w.service.cluster(w.run);
    const research = new ResearchService(w.repo);
    const [first] = w.repo.clusters(w.run);
    research.editCluster(first.id, { name: 'Tên tay' }, 'dev');
    expect(research.lostEdits(w.run, 'cluster')).toBe(1);
    expect(w.repo.clusters(w.run)[0].name.edited).toBe('Tên tay');
    research.editCluster(first.id, { reset: true }, 'dev');
    expect(research.lostEdits(w.run, 'cluster')).toBe(0);
  });
});

describe('search approval edge cases', () => {
  it('keeps a thin cached result queued instead of clustering it', async () => {
    const search = jest.fn().mockResolvedValue(found([1, 2]));
    const w = world(search);
    await w.serp.get('a');
    w.add('a');
    await w.step.search(w.run, 1);
    expect(w.states()).toEqual(['failed']);
  });

  it('cannot be approved twice', async () => {
    const w = world(good());
    w.add('a');
    w.step.approve(w.run, 2);
    expect(() => w.step.approve(w.run, 2)).toThrow();
    await w.step.search(w.run, 2);
    expect(w.states()).toEqual(['done']);
  });

  it('can return to the budget gate after a finished or failed run', () => {
    const w = world(good());
    w.add('a');
    for (const status of ['done', 'failed'] as const) {
      w.repo.setStatus(w.run, status);
      w.step.reopen(w.run);
      expect(w.repo.run(w.run)?.status).toBe('awaiting_budget');
    }
    w.repo.setStatus(w.run, 'searching');
    expect(() => w.step.reopen(w.run)).toThrow();
  });
});

describe('hand-over to competitor research', () => {
  it('gives the head as focus keyword and the rest as secondary', () => {
    const w = world(good());
    w.add('a', 'b');
    const [a, b] = w.repo.keywords(w.run);
    const id = w.repo.addCluster(w.run, {
      name: aiValue('cụm'),
      headKeywordId: aiValue(a.id),
      intent: aiValue(null),
      reason: 'r',
      evidence: [],
      ownPosition: null,
      flagged: false,
    });
    for (const k of [a, b])
      w.repo.updateKeyword(k.id, { clusterId: aiValue(id) });
    expect(new ResearchService(w.repo).handoff(id)).toEqual({
      clusterId: id,
      name: 'cụm',
      intent: null,
      focusKeyword: 'a',
      secondaryKeywords: ['b'],
    });
  });
});

describe('restarted search job', () => {
  it('does not search again once searching is finished', () => {
    const w = world(good());
    w.repo.setStatus(w.run, 'clustering');
    expect(w.step.alreadySearched(w.run)).toBe(true);
    w.repo.setStatus(w.run, 'searching');
    expect(w.step.alreadySearched(w.run)).toBe(false);
  });
});

describe('candidatePairs', () => {
  it('lists the pairs the AI may be asked about: 4 to 6 shared pages', () => {
    const item = (id: number, pages: number[]) => ({
      id,
      urls: u(...pages),
      volume: null,
      rank: id,
    });
    const pairs = candidatePairs([
      item(1, range(1, 10)),
      item(2, range(5, 14)),
      item(3, range(1, 10)),
      item(4, range(50, 59)),
    ]);
    expect(pairs.map(([x, y]) => [x.id, y.id])).toEqual([
      [1, 2],
      [2, 3],
    ]);
  });
});

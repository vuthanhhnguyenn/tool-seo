import { ConflictException, NotFoundException } from '@nestjs/common';
import type { RunStatus } from '@seo/shared';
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

describe('Run written before the new product switch', () => {
  it('reads newProduct as false', async () => {
    const { repo, db } = await memoryRepo();
    const run = await repo.createRun(['a'], 36, false, 'u');
    await db
      .collection<{ _id: number; [key: string]: any }>('research_runs')
      .updateOne({ _id: run }, { $unset: { newProduct: '' } });

    expect((await repo.run(run))!.newProduct).toBe(false);
    expect((await repo.runs())[0].newProduct).toBe(false);
  });
});

describe('Keyword location', () => {
  async function oneKeyword() {
    const { repo, db } = await memoryRepo();
    const run = await repo.createRun(['a'], 36, false, 'u');
    await repo.addKeywords(run, [
      { text: 'thùng carton tại Hà Nội', source: 'seed' },
    ]);
    const [k] = await repo.keywords(run);
    return { repo, db, run, k, service: new ResearchService(repo) };
  }

  it('starts a new keyword as not grouped yet', async () => {
    const { k } = await oneKeyword();
    expect(k.location.ai).toBeNull();
  });

  it('reads a location even when the row predates the field', async () => {
    const { repo, db, run, k } = await oneKeyword();
    await db
      .collection<{ _id: number; [key: string]: any }>('keywords')
      .updateOne({ _id: k.id }, { $unset: { location: '' } });

    expect((await repo.keywords(run))[0].location.ai).toBeNull();
    expect((await repo.keyword(k.id))!.location.ai).toBeNull();
  });

  it('edits an empty location and resets both back to the AI value', async () => {
    const { repo, k, service } = await oneKeyword();

    await service.editKeyword(k.id, { location: 'Hà Nội' }, 'u');
    const edited = (await repo.keyword(k.id))!.location;
    expect(effective(edited)).toBe('Hà Nội');
    expect(edited.edited).toBe('Hà Nội');
    expect(edited.editedBy).toBe('u');

    await service.editKeyword(k.id, { location: '' }, 'u');
    expect((await repo.keyword(k.id))!.location.edited).toBe('');

    await service.editKeyword(k.id, { reset: true }, 'u');
    expect((await repo.keyword(k.id))!.location.edited).toBeNull();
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

describe('ResearchService.editKeywords', () => {
  it('applies every edit of one request', async () => {
    const w = await world();
    const got = await w.service.editKeywords(
      [
        { id: w.low.id, status: 'drop' },
        { id: w.high.id, status: 'keep' },
      ],
      'u',
    );
    expect(got).toBe(2);
    expect(effective((await w.repo.keyword(w.low.id))!.status)).toBe('drop');
    expect(effective((await w.repo.keyword(w.high.id))!.status)).toBe('keep');
  });

  it('still moves the head when its keyword leaves the cluster', async () => {
    const w = await world();
    await w.service.editKeywords([{ id: w.head.id, clusterId: w.second }], 'u');
    expect(effective((await w.repo.cluster(w.first))!.headKeywordId)).toBe(
      w.high.id,
    );
  });
});

describe('ResearchService.prepareLocations', () => {
  async function runAt(status: RunStatus) {
    const w = await world();
    await w.repo.setStatus(w.run, status);
    return w;
  }

  const busy: RunStatus[] = [
    'collecting',
    'filtering',
    'searching',
    'clustering',
  ];

  it('refuses while another step is running', async () => {
    for (const status of busy) {
      const w = await runAt(status);
      await expect(w.service.prepareLocations(w.run)).rejects.toBeInstanceOf(
        ConflictException,
      );
    }
  });

  it('allows idle statuses', async () => {
    for (const status of ['awaiting_budget', 'done', 'failed'] as const) {
      const w = await runAt(status);
      await expect(w.service.prepareLocations(w.run)).resolves.toBeUndefined();
    }
  });

  it('does not know a missing run', async () => {
    const { service } = await world();
    await expect(service.prepareLocations(999)).rejects.toBeInstanceOf(
      NotFoundException,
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

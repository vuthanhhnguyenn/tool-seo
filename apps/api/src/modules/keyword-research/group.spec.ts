// Grouping with a fake AI: article-sized clusters, the rest placed into them.
import { parseSuggestions } from '../../core/search/suggest.client';
import { GroupService } from './group.service';
import { aiValue } from './research.repo';
import { differentSpec } from './rules/group.rules';
import { memoryRepo } from './testing';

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

type Call = { task: string; vars: { tu_khoa: string; cum?: string } };
const ids = (o: Call) =>
  o.vars.tu_khoa
    .split('\n')
    .filter(Boolean)
    .map((l) => Number(l.split(':')[0]));
const group = (memberIds: number[]) => ({
  headId: memberIds[0],
  memberIds,
  name: 'thùng carton',
  intent: 'commercial',
  reason: 'Cùng nhu cầu mua thùng carton.',
});
/** First cluster id listed in the prompt of an assign call. */
const firstCluster = (o: Call) => Number((o.vars.cum ?? '').split(':')[0]);

/** Groups every word it is given, or leaves out `skip` ids; assigns into the first cluster. */
function fakeAi(skip: (id: number) => boolean = () => false) {
  return jest.fn((o: Call) => {
    if (o.task === 'cl-assign')
      return Promise.resolve({
        placed: ids(o)
          .filter((id) => !skip(id))
          .map((id) => ({ id, clusterId: firstCluster(o) })),
        newGroups: [],
      });
    return Promise.resolve({
      groups: [group(ids(o).filter((id) => !skip(id)))],
      unsure: [],
    });
  });
}

async function world(
  n: number,
  status: (i: number) => 'keep' | 'review' | 'drop' = () => 'keep',
) {
  const { repo } = await memoryRepo();
  const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
  await repo.addKeywords(
    run,
    Array.from({ length: n }, (_, i) => ({
      text: `thùng carton ${i + 1}`,
      source: 'suggest' as const,
    })),
  );
  const all = await repo.keywords(run);
  for (const [i, k] of all.entries())
    await repo.updateKeyword(k.id, { status: aiValue(status(i)) });
  return { repo, run };
}

const clustered = async (w: Awaited<ReturnType<typeof world>>) =>
  (await w.repo.keywords(w.run)).filter((k) => k.clusterId.ai !== null).length;
const notes = async (w: Awaited<ReturnType<typeof world>>) =>
  (await w.repo.run(w.run))!.notes.join(' ');

describe('GroupService.group', () => {
  it('groups kept and review words, never dropped ones', async () => {
    const w = await world(3, (i) => (['keep', 'review', 'drop'] as const)[i]);
    const call = fakeAi();
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(ids(call.mock.calls[0][0])).toHaveLength(2);
    expect(await clustered(w)).toBe(2);
  });

  it('groups 150 words at once and places the rest into the clusters', async () => {
    const w = await world(160);
    const call = fakeAi();
    await new GroupService(w.repo, { call } as never).group(w.run);
    const tasks = call.mock.calls.map((c) => [c[0].task, ids(c[0]).length]);
    expect(tasks).toEqual([
      ['cl-group', 150],
      ['cl-assign', 10],
    ]);
    expect(await clustered(w)).toBe(160);
  });

  it('places words the grouping missed, and notes those still missed', async () => {
    const w = await world(4);
    const all = await w.repo.keywords(w.run);
    const lost = new Set([all[2].id, all[3].id]);
    const placedLater = all[2].id;
    const call = jest.fn((o: Call) =>
      o.task === 'cl-assign'
        ? Promise.resolve({
            placed: [{ id: placedLater, clusterId: firstCluster(o) }],
            newGroups: [],
          })
        : Promise.resolve({
            groups: [group(ids(o).filter((id) => !lost.has(id)))],
            unsure: [],
          }),
    );
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(await clustered(w)).toBe(3);
    expect(await notes(w)).toContain('1 từ chưa xếp được vào cụm');
  });

  it('keeps the clusters when the AI only breaks cosmetic rules', async () => {
    const w = await world(3);
    const call = jest.fn((o: Call) => {
      const [a, b, c] = ids(o);
      return Promise.resolve({
        groups: [
          {
            ...group([a, b]),
            name: 'Thùng carton đóng hàng và chuyển nhà giá rẻ',
            reason: '',
          },
          // A word listed twice stays where it was first put; a bad intent is left empty.
          { ...group([b, c]), headId: a, intent: 'mua' },
        ],
        unsure: [],
      });
    });
    await new GroupService(w.repo, { call } as never).group(w.run);
    const clusters = await w.repo.clusters(w.run);
    expect(clusters.map((c) => c.intent.ai)).toEqual(['commercial', null]);
    expect(await clustered(w)).toBe(3);
    const keywords = await w.repo.keywords(w.run);
    expect(keywords[1].clusterId.ai).toBe(clusters[0].id);
  });

  it('a failed grouping leaves no clusters and a note', async () => {
    const w = await world(3);
    const call = jest.fn().mockRejectedValue(new Error('AI hỏng'));
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(await w.repo.clusters(w.run)).toEqual([]);
    expect(await notes(w)).toContain('AI không gom cụm được');
  });

  it('a failed regroup keeps the old clusters and the user edits', async () => {
    const w = await world(3);
    await new GroupService(w.repo, { call: fakeAi() } as never).group(w.run);
    const [cluster] = await w.repo.clusters(w.run);
    await w.repo.updateCluster(cluster.id, {
      name: { ...cluster.name, edited: 'tên tôi đặt', editedBy: 'u' },
    });
    const broken = jest.fn().mockRejectedValue(new Error('AI hỏng'));
    await new GroupService(w.repo, { call: broken } as never).group(w.run);
    const after = await w.repo.clusters(w.run);
    expect(after.map((c) => c.name.edited)).toEqual(['tên tôi đặt']);
    expect(await clustered(w)).toBe(3);
    expect(await notes(w)).toContain('giữ nguyên cụm cũ');
  });
});

describe('GroupService.assign', () => {
  async function plusOne(text: string, n: number) {
    const w = await world(n);
    await new GroupService(w.repo, { call: fakeAi() } as never).group(w.run);
    await w.repo.addKeywords(w.run, [{ text, source: 'suggest' }]);
    const fresh = (await w.repo.keywords(w.run)).at(-1)!;
    await w.repo.updateKeyword(fresh.id, { status: aiValue('keep' as const) });
    return { ...w, fresh };
  }

  it('places only unclustered words and leaves edited clusters alone', async () => {
    const w = await plusOne('thùng carton mới', 2);
    const [cluster] = await w.repo.clusters(w.run);
    await w.repo.updateCluster(cluster.id, {
      name: { ...cluster.name, edited: 'tên tôi đặt', editedBy: 'u' },
    });
    const call = fakeAi();
    await new GroupService(w.repo, { call } as never).assign(w.run);
    expect(call.mock.calls.map((c) => [c[0].task, ids(c[0])])).toEqual([
      ['cl-assign', [w.fresh.id]],
    ]);
    expect((await w.repo.keyword(w.fresh.id))!.clusterId.ai).toBe(cluster.id);
    expect((await w.repo.clusters(w.run))[0].name.edited).toBe('tên tôi đặt');
  });

  it('opens a new cluster when a word fits none', async () => {
    const w = await plusOne('băng keo trong', 1);
    const call = jest.fn(() =>
      Promise.resolve({
        placed: [],
        newGroups: [
          {
            headId: w.fresh.id,
            memberIds: [w.fresh.id],
            name: 'Băng keo trong',
            intent: 'commercial',
            reason: 'Loại hàng khác thùng carton.',
          },
        ],
      }),
    );
    await new GroupService(w.repo, { call } as never).assign(w.run);
    expect(await w.repo.clusters(w.run)).toHaveLength(2);
    expect((await w.repo.keyword(w.fresh.id))!.clusterId.ai).not.toBeNull();
  });
});

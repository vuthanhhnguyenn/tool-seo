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

type Call = {
  task: string;
  vars: { tu_khoa: string; cum?: string; cum_nhap: string; luu_y?: string };
};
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

/** Groups every word it is given, or leaves out `skip` ids; assigns into the first cluster; edits nothing. */
function fakeAi(skip: (id: number) => boolean = () => false) {
  let draft: ReturnType<typeof group>[] = [];
  return jest.fn((o: Call) => {
    if (o.task === 'cl-assign')
      return Promise.resolve({
        placed: ids(o)
          .filter((id) => !skip(id))
          .map((id) => ({ id, clusterId: firstCluster(o) })),
        newGroups: [],
      });
    if (o.task === 'cl-refine')
      return Promise.resolve({ analysis: 'Giữ nguyên.', groups: draft });
    draft = [group(ids(o).filter((id) => !skip(id)))];
    return Promise.resolve({ groups: draft, unsure: [] });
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
  it('keeps different layer counts in separate clusters when they are not compared', async () => {
    const w = await world(2);
    const [three, five] = await w.repo.keywords(w.run);
    await w.repo.updateKeyword(three.id, { text: 'thùng carton 3 lớp' });
    await w.repo.updateKeyword(five.id, { text: 'thùng carton 5 lớp' });

    await new GroupService(w.repo, { call: fakeAi() } as never).group(w.run);

    expect(await notes(w)).not.toContain('AI không gom cụm được');
    const grouped = await w.repo.keywords(w.run);
    expect(grouped.map((k) => k.clusterId.ai)).toHaveLength(2);
    expect(new Set(grouped.map((k) => k.clusterId.ai)).size).toBe(2);
  });

  it('keeps both layer counts together for an explicit comparison query', async () => {
    const w = await world(3);
    const [three, five, compare] = await w.repo.keywords(w.run);
    await w.repo.updateKeyword(three.id, { text: 'thùng carton 3 lớp' });
    await w.repo.updateKeyword(five.id, { text: 'thùng carton 5 lớp' });
    await w.repo.updateKeyword(compare.id, { text: 'so sánh thùng carton 3 lớp và 5 lớp' });

    await new GroupService(w.repo, { call: fakeAi() } as never).group(w.run);

    const grouped = await w.repo.keywords(w.run);
    expect(new Set(grouped.map((k) => k.clusterId.ai)).size).toBe(1);
  });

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
    const tasks = call.mock.calls.map((c) => [
      c[0].task,
      c[0].task === 'cl-refine' ? 0 : ids(c[0]).length,
    ]);
    // One cluster of 150 words is a blob, so the editor is asked a second time.
    expect(tasks.map((t) => t[0])).toEqual([
      'cl-group',
      'cl-refine',
      'cl-refine',
      'cl-assign',
    ]);
    expect(tasks[0][1]).toBe(150);
    expect(tasks[3][1]).toBe(10);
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

  it('lets the AI editor merge clusters and notes its analysis', async () => {
    const w = await world(4);
    const call = jest.fn((o: Call) => {
      if (o.task === 'cl-refine') {
        const all = o.vars.cum_nhap
          .split('\n')
          .filter((l) => /^\d+:/.test(l))
          .map((l) => Number(l.split(':')[0]));
        return Promise.resolve({
          analysis: 'Hai cụm nháp trả lời cùng một bài nên gộp.',
          groups: [group(all)],
        });
      }
      const [a, b, c, d] = ids(o);
      return Promise.resolve({
        groups: [group([a, b]), group([c, d])],
        unsure: [],
      });
    });
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(await w.repo.clusters(w.run)).toHaveLength(1);
    expect(await clustered(w)).toBe(4);
    expect(await notes(w)).toContain('Hai cụm nháp trả lời cùng một bài');
  });

  it('asks the editor again when there are too many clusters, and keeps the shorter plan', async () => {
    const w = await world(30);
    let refines = 0;
    const call = jest.fn((o: Call) => {
      const all = (o.vars.tu_khoa ?? o.vars.cum_nhap)
        .split('\n')
        .filter((l) => /^\d+:/.test(l))
        .map((l) => Number(l.split(':')[0]));
      if (o.task === 'cl-refine') {
        refines++;
        // First round keeps 15 clusters of two words; the second merges them into 3.
        const size = refines === 1 ? 2 : 10;
        const groups = [];
        for (let i = 0; i < all.length; i += size)
          groups.push(group(all.slice(i, i + size)));
        return Promise.resolve({ analysis: `Vòng ${refines}.`, groups });
      }
      return Promise.resolve({ groups: [group(all)], unsure: [] });
    });
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(refines).toBe(2);
    expect(await w.repo.clusters(w.run)).toHaveLength(3);
    expect(call.mock.calls.at(-1)![0].vars).toHaveProperty('luu_y');
  });

  it('asks the editor again to split a cluster over 35 words', async () => {
    const w = await world(40);
    let refines = 0;
    const call = jest.fn((o: Call) => {
      const all = (o.vars.tu_khoa ?? o.vars.cum_nhap)
        .split('\n')
        .filter((l) => /^\d+:/.test(l))
        .map((l) => Number(l.split(':')[0]));
      if (o.task === 'cl-refine') {
        refines++;
        const groups =
          refines === 1
            ? [group(all.slice(0, 38)), group(all.slice(38))]
            : [0, 10, 20, 30].map((i) => group(all.slice(i, i + 10)));
        return Promise.resolve({ analysis: '', groups });
      }
      return Promise.resolve({ groups: [group(all)], unsure: [] });
    });
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(refines).toBe(2);
    expect(await w.repo.clusters(w.run)).toHaveLength(4);
    expect(call.mock.calls.at(-1)![0].vars.luu_y).toContain('trên 35 từ');
  });

  it('keeps the draft when the editor fails or loses words', async () => {
    const lossy = await world(4);
    const call = jest.fn((o: Call) =>
      o.task === 'cl-refine'
        ? Promise.resolve({ analysis: '', groups: [] })
        : Promise.resolve({ groups: [group(ids(o))], unsure: [] }),
    );
    await new GroupService(lossy.repo, { call } as never).group(lossy.run);
    expect(await clustered(lossy)).toBe(4);
    expect(await notes(lossy)).toContain('dùng bản trước đó');

    const broken = await world(4);
    const fails = jest.fn((o: Call) =>
      o.task === 'cl-refine'
        ? Promise.reject(new Error('AI hỏng'))
        : Promise.resolve({ groups: [group(ids(o))], unsure: [] }),
    );
    await new GroupService(broken.repo, { call: fails } as never).group(
      broken.run,
    );
    expect(await clustered(broken)).toBe(4);
    expect(await notes(broken)).toContain('dùng bản trước đó');
  });

  it('places words the editor left out and ignores unknown or repeated ids', async () => {
    const w = await world(4);
    const call = jest.fn((o: Call) => {
      if (o.task === 'cl-refine') {
        const all = o.vars.cum_nhap
          .split('\n')
          .filter((l) => /^\d+:/.test(l))
          .map((l) => Number(l.split(':')[0]));
        return Promise.resolve({
          analysis: 'Bỏ sót một từ.',
          groups: [group([...all.slice(0, 3), 99999, all[0]])],
        });
      }
      if (o.task === 'cl-assign')
        return Promise.resolve({
          placed: ids(o).map((id) => ({ id, clusterId: firstCluster(o) })),
          newGroups: [],
        });
      return Promise.resolve({ groups: [group(ids(o))], unsure: [] });
    });
    await new GroupService(w.repo, { call } as never).group(w.run);
    expect(await clustered(w)).toBe(4);
    expect(await w.repo.clusters(w.run)).toHaveLength(1);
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

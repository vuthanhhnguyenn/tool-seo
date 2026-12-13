// Keyword map with a fake AI and a fake catalog: candidates come from code, the AI only picks.
import { effective } from '@seo/shared';
import { MapService } from './map.service';
import { aiValue } from './research.repo';
import { memoryRepo } from './testing';

const page = { id: 'p1', title: 'Thùng carton', url: 'https://hupuna.com/thung-carton', kind: 'page' as const };

async function world(linkTargets: () => (typeof page)[]) {
  const { repo } = await memoryRepo();
  const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
  await repo.addKeywords(run, [{ text: 'thùng carton', source: 'suggest' }]);
  const [k] = await repo.keywords(run);
  const cid = await repo.addCluster(run, {
    name: aiValue('thùng carton'),
    headKeywordId: aiValue(k.id),
    intent: aiValue('commercial'),
    reason: 'r',
    evidence: [],
    ownPosition: null,
    flagged: false,
  });
  return { repo, run, cid, catalog: { linkTargets } };
}
const svc = (w: Awaited<ReturnType<typeof world>>, decisions: object[]) => {
  const call = jest.fn(() => Promise.resolve({ decisions }));
  return { call, service: new MapService(w.repo, w.catalog as never, { call } as never) };
};

describe('MapService.run', () => {
  it('stores an existing page picked among the candidates, with its reason', async () => {
    const w = await world(() => [page]);
    const { service } = svc(w, [
      { clusterId: w.cid, kind: 'existing', url: page.url, title: page.title, reason: 'Đúng trang danh mục.' },
    ]);
    expect(await service.run(w.run, false)).toEqual({ mapped: 1, skippedEdited: 0, lostEdits: 0 });
    const t = effective((await w.repo.cluster(w.cid))!.target!);
    expect(t).toMatchObject({ kind: 'existing', url: page.url });
  });

  it('turns a URL outside the candidates into "later" after the fix round', async () => {
    const w = await world(() => [page]);
    const { service, call } = svc(w, [
      { clusterId: w.cid, kind: 'existing', url: 'https://other.vn/x', title: 'x', reason: 'Bịa.' },
    ]);
    await service.run(w.run, false);
    expect(call).toHaveBeenCalledTimes(2);
    expect(effective((await w.repo.cluster(w.cid))!.target!).kind).toBe('later');
  });

  it('keeps hand edits unless overwrite is asked, and reports the count', async () => {
    const w = await world(() => []);
    const { service } = svc(w, [{ clusterId: w.cid, kind: 'new', title: 'Bài mới', reason: 'Chưa có trang.' }]);
    await service.run(w.run, false);
    await service.edit(w.cid, { kind: 'later', reason: 'Để sau.' }, 'dev');
    expect(await service.run(w.run, false)).toEqual({ mapped: 0, skippedEdited: 1, lostEdits: 0 });
    expect(effective((await w.repo.cluster(w.cid))!.target!).kind).toBe('later');
    expect(await service.run(w.run, true)).toEqual({ mapped: 1, skippedEdited: 0, lostEdits: 1 });
    expect(effective((await w.repo.cluster(w.cid))!.target!).kind).toBe('new');
  });

  it('reverts a hand edit to the AI answer', async () => {
    const w = await world(() => []);
    const { service } = svc(w, [{ clusterId: w.cid, kind: 'new', title: 'Bài mới', reason: 'Chưa có.' }]);
    await service.run(w.run, false);
    await service.edit(w.cid, { kind: 'later', reason: 'x' }, 'dev');
    await service.edit(w.cid, null, 'dev');
    expect(effective((await w.repo.cluster(w.cid))!.target!).kind).toBe('new');
  });
});

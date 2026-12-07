// Cases a-h of Task 4: the AI gathers locations from keywords in batches.
import { effective } from '@seo/shared';
import { LocationService } from './location.service';
import { aiValue } from './research.repo';
import { memoryRepo } from './testing';

type Opts = { vars: { tu_khoa: string; nhan_da_co: string; loi: string } };
type Place = {
  id: number;
  location: string | null;
  matchedText: string | null;
  reason: string;
};
const idsOf = (o: Opts) =>
  o.vars.tu_khoa.split('\n').map((l) => Number(l.split(':')[0]));
const linesOf = (o: Opts) =>
  Object.fromEntries(
    o.vars.tu_khoa
      .split('\n')
      .map((l) => l.split(/:(.+)/) as [string, string])
      .map(([id, text]) => [Number(id), text]),
  );

/** Answer the way the real AI would: only name places the keyword really mentions. */
const answer = (
  per: (id: number, text: string) => Place = (id) => ({
    id,
    location: null,
    matchedText: null,
    reason: 'Không có địa điểm trong từ',
  }),
) =>
  jest.fn((o: Opts) =>
    Promise.resolve({
      places: idsOf(o).map((id) => per(id, linesOf(o)[id] ?? '')),
    }),
  );

const handEdit = (label: string) => ({
  ...aiValue(label),
  edited: label,
  editedBy: 'dev',
  editedAt: '2026-12-07',
});

describe('LocationService', () => {
  async function make(call: jest.Mock, texts: string[]) {
    const { repo } = await memoryRepo();
    const run = await repo.createRun(['hạt giống'], 36, false, 'dev');
    await repo.addKeywords(
      run,
      texts.map((text) => ({ text, source: 'ai' as const })),
    );
    return { repo, run, service: new LocationService(repo, { call } as never) };
  }
  const rows = async (m: Awaited<ReturnType<typeof make>>) =>
    await m.repo.keywords(m.run);
  const locations = async (m: Awaited<ReturnType<typeof make>>) =>
    (await rows(m)).map((k) => effective(k.location));

  it('saves a place name with its reason, and an empty label for no place', async () => {
    const call = answer((id, text) =>
      text.includes('hà nội')
        ? {
            id,
            location: 'Hà Nội',
            matchedText: 'hà nội',
            reason: 'Từ có chữ hà nội',
          }
        : {
            id,
            location: null,
            matchedText: null,
            reason: 'Không có địa điểm',
          },
    );
    const m = await make(call, ['hộp carton hà nội', 'hộp carton']);
    await m.service.gather(m.run);
    const [withPlace, without] = await rows(m);
    expect(withPlace.location.ai).toBe('Hà Nội');
    expect(withPlace.location.aiReason).toBe('Từ có chữ hà nội');
    expect(without.location.ai).toBe('');
  });

  it('stores two spellings of one place under the same label', async () => {
    const call = answer((id, text) =>
      text.includes('hà nội')
        ? {
            id,
            location: 'Hà Nội',
            matchedText: 'hà nội',
            reason: 'Từ có hà nội',
          }
        : {
            id,
            location: 'ha noi',
            matchedText: 'ha noi',
            reason: 'Từ có ha noi',
          },
    );
    const m = await make(call, ['in hộp tại hà nội', 'hộp carton ha noi']);
    await m.service.gather(m.run);
    expect(await locations(m)).toEqual(['Hà Nội', 'Hà Nội']);
  });

  it('never touches a hand-edited location and hides that word from the AI', async () => {
    const call = answer((id) => ({
      id,
      location: 'Hà Nội',
      matchedText: 'hà nội',
      reason: 'r',
    }));
    const m = await make(call, ['hộp carton hà nội']);
    const [k] = await rows(m);
    await m.repo.updateKeyword(k.id, { location: handEdit('Bắc Ninh') });
    await m.service.gather(m.run);
    expect(call).not.toHaveBeenCalled();
    const [after] = await rows(m);
    expect([after.location.edited, effective(after.location)]).toEqual([
      'Bắc Ninh',
      'Bắc Ninh',
    ]);
  });

  it('skips words the filter already dropped', async () => {
    const call = answer((id) => ({
      id,
      location: 'Hà Nội',
      matchedText: 'hà nội',
      reason: 'r',
    }));
    const m = await make(call, ['hộp carton hà nội', 'hộp carton']);
    const [dropped, keep] = await rows(m);
    await m.repo.updateKeyword(dropped.id, {
      status: aiValue('drop', 'khác ngành'),
    });
    await m.service.gather(m.run);
    expect(idsOf(call.mock.calls[0][0])).not.toContain(dropped.id);
    expect(idsOf(call.mock.calls[0][0])).toContain(keep.id);
  });

  it('offers existing labels, including hand-edited ones, to a later call', async () => {
    const call = answer((id, text) =>
      text.includes('hà nội')
        ? { id, location: 'Hà Nội', matchedText: 'hà nội', reason: 'r' }
        : { id, location: null, matchedText: null, reason: 'không có' },
    );
    const m = await make(call, ['hộp carton hà nội', 'băng keo']);
    await m.service.gather(m.run);
    expect(call.mock.calls[0][0].vars.nhan_da_co).toBe('(chưa có)');
    const [, băngKeo] = await rows(m);
    await m.repo.updateKeyword(băngKeo.id, { location: handEdit('Bắc Ninh') });
    await m.service.gather(m.run);
    expect(call.mock.calls[1][0].vars.nhan_da_co).toMatch(/Hà Nội/);
    expect(call.mock.calls[1][0].vars.nhan_da_co).toMatch(/Bắc Ninh/);
  });

  it('keeps every word of a broken batch empty and still gathers the rest', async () => {
    const texts = Array.from({ length: 31 }, (_, i) =>
      i === 30 ? 'hộp carton hà nội' : `từ ${i}`,
    );
    const call = jest.fn((o: Opts) => {
      if (idsOf(o).some((id) => Number(id) === 1))
        return Promise.reject(new Error('AI lỗi'));
      return Promise.resolve({
        places: [
          {
            id: 31,
            location: 'Hà Nội',
            matchedText: 'hà nội',
            reason: 'Từ có hà nội',
          },
        ],
      });
    });
    const m = await make(call, texts);
    await m.service.gather(m.run);
    const all = await rows(m);
    const broken = all.filter((k) => k.id !== 31);
    const last = all.find((k) => k.id === 31);
    expect(broken.every((k) => k.location.ai === null)).toBe(true);
    expect(last!.location.ai).toBe('Hà Nội');
    expect((await m.repo.run(m.run))!.notes.join(' ')).toMatch(
      /30 từ chưa gom được địa điểm/,
    );
  });

  it('keeps a word empty when the evidence stays outside the keyword', async () => {
    const call = answer((id) => ({
      id,
      location: 'Hà Nội',
      matchedText: 'quận 7',
      reason: 'Từ nói về Hà Nội quận 7',
    }));
    const m = await make(call, ['hộp carton hà nội']);
    await m.service.gather(m.run);
    expect(call).toHaveBeenCalledTimes(3);
    const [k] = await rows(m);
    expect(k.location.ai).toBe(null);
  });

  it('reports progress to 100 percent', async () => {
    const call = answer();
    const m = await make(call, ['hộp carton hà nội', 'hộp carton']);
    const seen: number[] = [];
    await m.service.gather(m.run, (p) => seen.push(p));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[seen.length - 1]).toBe(100);
  });
});

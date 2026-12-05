import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { type FilterInput, filterRules } from './rules/filter.rules';
import { FilterService } from './filter.service';
import { fakeCatalog, memoryRepo } from './testing';

const cfg = loadRuleConfig();
const verdict = (id: number, extra: object = {}) => ({
  id,
  keep: true,
  dropReason: null,
  groupId: 315 as number | null,
  confidence: 0.9,
  reason: 'Sản phẩm nắp đối có trong catalog',
  ...extra,
});
const input = (v: object[], extra: Partial<FilterInput> = {}): FilterInput => ({
  inputIds: [1],
  verdicts: v as FilterInput['verdicts'],
  groupIds: [36, 315],
  newProduct: false,
  ...extra,
});
const dropped = (dropReason: string | null) =>
  verdict(1, { keep: false, dropReason, groupId: null });

const cases: [string, FilterInput, boolean][] = [
  ['FI-01', input([dropped('khac_nganh')]), true],
  ['FI-01', input([dropped(null)]), false],
  ['FI-01', input([verdict(1, { dropReason: 'khac_nganh' })]), false],
  ['FI-02', input([verdict(1)]), true],
  ['FI-02', input([verdict(1, { groupId: 999 })]), false],
  ['FI-03', input([dropped('khac_nganh')]), true],
  ['FI-03', input([dropped('luot_tim_thap')]), false],
  ['FI-04', input([dropped('khong_ban_san_pham_nay')]), true],
  [
    'FI-04',
    input([dropped('khong_ban_san_pham_nay')], { newProduct: true }),
    false,
  ],
  ['FI-04', input([dropped('khac_nganh')], { newProduct: true }), true],
  ['FI-05', input([verdict(1)]), true],
  ['FI-05', input([]), false],
  ['G-04', input([verdict(1)]), true],
  ['G-04', input([verdict(1, { reason: 'vì phù hợp' })]), false],
  ['G-04', input([verdict(1, { reason: 'Một câu. Hai câu. Ba câu.' })]), false],
  ['G-05', input([verdict(1)]), true],
  ['G-05', input([verdict(1, { confidence: 1.4 })]), false],
  ['G-14', input([verdict(1)]), true],
  ['G-14', input([verdict(1), verdict(1)]), false],
  ['G-14', input([verdict(1), verdict(7)]), false],
];

describe('filter rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, i, ok) => {
    const r = await runRules(
      filterRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.passed]).toEqual([id, ok]);
  });
});

describe('FilterService', () => {
  type Opts = { vars: { tu_khoa: string; san_pham_moi: string } };
  const idsOf = (o: Opts) =>
    o.vars.tu_khoa.split('\n').map((l) => Number(l.split(':')[0]));
  const answerAll = (extra: (id: number) => object = () => ({})) =>
    jest.fn((o: Opts) =>
      Promise.resolve({
        verdicts: idsOf(o).map((id) => verdict(id, extra(id))),
      }),
    );

  function make(
    call: jest.Mock,
    texts: string[],
    competitors: string[] = [],
    newProduct = false,
  ) {
    const repo = memoryRepo();
    const catalog = {
      ...fakeCatalog(),
      company: () => ({ ...fakeCatalog().company(), competitors }),
    };
    const run = repo.createRun(['hạt giống'], 36, false, 'dev', newProduct);
    repo.addKeywords(
      run,
      texts.map((text) => ({ text, source: 'ai' as const })),
    );
    return {
      repo,
      run,
      service: new FilterService(repo, catalog, { call } as never),
    };
  }
  const states = (m: ReturnType<typeof make>) =>
    m.repo.keywords(m.run).map((k) => k.status.ai);

  it('drops competitor keywords by code before asking the AI', async () => {
    const call = answerAll();
    const m = make(
      call,
      ['thùng carton bao bì abc', 'thùng carton'],
      ['Bao Bì ABC'],
    );
    await m.service.filter(m.run);
    const [first] = m.repo.keywords(m.run);
    expect([first.status.ai, first.dropReason]).toEqual([
      'drop',
      'ten_doi_thu',
    ]);
    expect(idsOf(call.mock.calls[0][0])).not.toContain(first.id);
    expect(m.repo.run(m.run)?.status).toBe('awaiting_budget');
    expect(m.repo.run(m.run)?.notes.join(' ')).toMatch(
      /Thời gian: lọc \d+ giây/,
    );
  });

  it('keeps low volume words for the AI to judge', async () => {
    const call = answerAll();
    const m = make(call, ['ít người tìm', 'chưa có số']);
    const [low] = m.repo.keywords(m.run);
    m.repo.updateKeyword(low.id, { volume: 0 });
    await m.service.filter(m.run);
    expect(idsOf(call.mock.calls[0][0])).toContain(low.id);
    expect(m.repo.keywords(m.run)[0].status.ai).toBe('keep');
  });

  it('works in batches of 30', async () => {
    const call = answerAll();
    const m = make(
      call,
      Array.from({ length: 31 }, (_, i) => `từ ${i}`),
    );
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('sends unsure verdicts to review and keeps dropped words stored', async () => {
    const call = answerAll((id) =>
      id === 1
        ? { confidence: 0.69 }
        : id === 2
          ? { confidence: 0.7 }
          : { keep: false, dropReason: 'khac_nganh', groupId: null },
    );
    const m = make(call, ['a', 'b', 'c']);
    await m.service.filter(m.run);
    expect(states(m)).toEqual(['review', 'keep', 'drop']);
  });

  it('never drops a seed on its own', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khac_nganh',
      groupId: null,
    }));
    const m = make(call, []);
    m.repo.addKeywords(m.run, [{ text: 'hạt giống', source: 'seed' }]);
    await m.service.filter(m.run);
    expect(states(m)).toEqual(['review']);
  });

  it('loses no keyword when the batch stays wrong after 2 fixes', async () => {
    const call = jest.fn((o: Opts) =>
      Promise.resolve({ verdicts: [verdict(idsOf(o)[0])] }),
    );
    const m = make(call, ['a', 'b']);
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(3);
    expect(states(m)).toEqual(['review', 'review']);
    expect(m.repo.run(m.run)?.notes.join(' ')).toContain('cần xem');
  });

  it('drops a word for a product the company does not sell', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khong_ban_san_pham_nay',
      groupId: null,
    }));
    const m = make(call, ['hộp giấy kraft']);
    await m.service.filter(m.run);
    expect(states(m)).toEqual(['drop']);
    expect(m.repo.keywords(m.run)[0].dropReason).toBe('khong_ban_san_pham_nay');
    expect(call.mock.calls[0][0].vars.san_pham_moi).toBe('tắt');
  });

  it('will not accept that reason when the run looks for new products', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khong_ban_san_pham_nay',
      groupId: null,
    }));
    const m = make(call, ['hộp giấy kraft'], [], true);
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls[0][0].vars.san_pham_moi).toBe('bật');
    expect(states(m)).toEqual(['review']);
  });

  it('filters an early source batch once while AI is still running', async () => {
    let resolve!: (value: { verdicts: object[] }) => void;
    const ai = jest.fn(
      () =>
        new Promise<{ verdicts: object[] }>((r) => {
          resolve = r;
        }),
    );
    const m = make(ai, []);
    m.repo.addKeywords(m.run, [{ text: 'từ gợi ý', source: 'suggest' }]);
    const pending = m.service.filterNew(m.run);
    await Promise.resolve();
    expect(ai).toHaveBeenCalledTimes(1);
    resolve({
      verdicts: [verdict(m.repo.keywords(m.run)[0].id)],
    });
    await pending;
    await m.service.filter(m.run);
    expect(ai).toHaveBeenCalledTimes(1);
    expect(m.repo.keywords(m.run)[0].status.ai).toBe('keep');
  });
});

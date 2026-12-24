import { LlmError } from '../../core/llm/llm.type';
import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { type FilterInput, filterRules } from './rules/filter.rules';
import { FilterService, matchingProducts, seedFacts } from './filter.service';
import { runScope } from './scope';
import { fakeCatalog, memoryRepo } from './testing';

const cfg = loadRuleConfig();
const verdict = (id: number, extra: object = {}) => ({
  id,
  keep: true,
  dropReason: null,
  groupId: 315 as number | null,
  confidence: 0.9,
  relevance: 4,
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
  ['G-04', input([verdict(1, { reason: '  ' })]), false],
  ['G-04', input([verdict(1, { reason: 'vì phù hợp' })]), false],
  ['G-04', input([verdict(1, { reason: 'Một câu. Hai câu. Ba câu.' })]), false],
  ['G-05', input([verdict(1)]), true],
  ['G-05', input([verdict(1, { confidence: 1.4 })]), false],
  ['G-06', input([verdict(1)]), true],
  ['G-06', input([verdict(1, { relevance: 0 })]), false],
  ['G-06', input([verdict(1, { relevance: 5.5 })]), false],
  ['G-14', input([verdict(1)]), true],
  ['G-14', input([verdict(1), verdict(1)]), false],
  ['G-14', input([verdict(1), verdict(7)]), false],
];

/** Lets the database round trips of a service finish before the test looks. */
const until = async (done: () => boolean) => {
  const deadline = Date.now() + 10_000;
  while (!done() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 1));
};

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
  type Opts = {
    vars: { tu_khoa: string; san_pham_moi: string; san_pham_khop: string };
  };
  const idsOf = (o: Opts) =>
    o.vars.tu_khoa.split('\n').map((l) => Number(l.split(':')[0]));
  const answerAll = (extra: (id: number) => object = () => ({})) =>
    jest.fn((o: Opts) =>
      Promise.resolve({
        verdicts: idsOf(o).map((id) => verdict(id, extra(id))),
      }),
    );

  async function make(
    call: jest.Mock,
    texts: string[],
    competitors: string[] = [],
    newProduct = false,
    auto = false,
  ) {
    const { repo } = await memoryRepo();
    const catalog = {
      ...fakeCatalog(),
      company: () => ({ ...fakeCatalog().company(), competitors }),
    };
    const run = await repo.createRun(
      ['hạt giống'],
      36,
      auto,
      'dev',
      newProduct,
    );
    await repo.addKeywords(
      run,
      texts.map((text) => ({ text, source: 'suggest' as const })),
    );
    return {
      repo,
      run,
      service: new FilterService(repo, catalog, { call } as never),
    };
  }
  const states = async (m: Awaited<ReturnType<typeof make>>) =>
    (await m.repo.keywords(m.run)).map((k) => k.status.ai);

  it('drops competitor keywords by code before asking the AI', async () => {
    const call = answerAll();
    const m = await make(
      call,
      ['thùng carton bao bì abc', 'thùng carton'],
      ['Bao Bì ABC'],
    );
    await m.service.filter(m.run);
    const [first] = await m.repo.keywords(m.run);
    expect([first.status.ai, first.dropReason]).toEqual([
      'drop',
      'ten_doi_thu',
    ]);
    expect(idsOf(call.mock.calls[0][0])).not.toContain(first.id);
    expect((await m.repo.run(m.run))!.status).toBe('done');
    expect((await m.repo.run(m.run))!.notes.join(' ')).toMatch(
      /Thời gian: lọc \d+ giây/,
    );
  });

  it('keeps low volume words for the AI to judge', async () => {
    const call = answerAll();
    const m = await make(call, ['ít người tìm', 'chưa có số']);
    const [low] = await m.repo.keywords(m.run);
    await m.repo.updateKeyword(low.id, { volume: 0 });
    await m.service.filter(m.run);
    expect(idsOf(call.mock.calls[0][0])).toContain(low.id);
    expect((await m.repo.keywords(m.run))[0].status.ai).toBe('keep');
  });

  it('works in batches of 30', async () => {
    const call = answerAll();
    const m = await make(
      call,
      Array.from({ length: 31 }, (_, i) => `từ ${i}`),
    );
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('asks the user only when the AI says it is unsure, and stores its lean', async () => {
    const call = answerAll((id) =>
      id === 1
        ? { confidence: 0.4, unsure: true }
        : id === 2
          ? { confidence: 0.5 }
          : { keep: false, dropReason: 'khac_nganh', groupId: null },
    );
    const m = await make(call, ['a', 'b', 'c']);
    await m.service.filter(m.run);
    expect(await states(m)).toEqual(['review', 'keep', 'drop']);
    expect((await m.repo.keywords(m.run)).map((k) => k.suggestion)).toEqual([
      'keep',
      'keep',
      'drop',
    ]);
  });

  it('persists relevance and explanation without changing confidence or inventing volume', async () => {
    const call = answerAll(() => ({
      relevance: 4,
      confidence: 0.72,
      reason: 'Thùng carton 3 lớp đúng loại hàng và quy cách được tìm.',
    }));
    const m = await make(call, ['thùng carton 3 lớp']);
    const [before] = await m.repo.keywords(m.run);

    await m.service.filter(m.run);

    const [result] = await m.repo.keywords(m.run);
    expect(result.id).toBe(before.id);
    expect(result.relevance).toBe(4);
    expect(result.confidence).toBe(0.72);
    expect(result.reason).toBe(
      'Thùng carton 3 lớp đúng loại hàng và quy cách được tìm.',
    );
    expect(result.volume ?? null).toBeNull();
  });

  it('keeps unsure keywords in review during automatic filtering', async () => {
    const call = answerAll(() => ({ unsure: true }));
    const m = await make(call, ['từ khóa chưa rõ'], [], false, true);

    await m.service.filter(m.run);

    expect(await states(m)).toEqual(['review']);
  });

  it('sends words in alphabetical batches so variants sit together', async () => {
    const call = answerAll();
    const m = await make(call, ['màng pe xanh', 'băng keo', 'màng pe đen']);
    await m.service.filter(m.run);
    const sent = call.mock.calls[0][0].vars.tu_khoa
      .split('\n')
      .map((l) => l.split(': ')[1]);
    expect(sent).toEqual(['băng keo', 'màng pe đen', 'màng pe xanh']);
  });

  it('leaves words the AI invented and nobody typed to the user', async () => {
    const m = await make(answerAll(), ['a', 'b']);
    const [a, b] = await m.repo.keywords(m.run);
    await m.repo.updateKeyword(a.id, { source: 'ai' });
    await m.repo.updateKeyword(b.id, { source: 'ai', seenIn: ['google'] });
    await m.service.filter(m.run);
    expect(await states(m)).toEqual(['review', 'keep']);
    expect((await m.repo.keyword(a.id))!.suggestion).toBe('keep');
  });

  const spelling = (fixes: Record<string, string>) =>
    jest.fn((o: Opts) =>
      Promise.resolve({
        verdicts: o.vars.tu_khoa.split('\n').map((line) => {
          const [id, text] = line.split(': ');
          return verdict(Number(id), { spelling: fixes[text] ?? '' });
        }),
      }),
    );
  const rows = async (m: Awaited<ReturnType<typeof make>>) =>
    (await m.repo.keywords(m.run)).map((k) => [
      k.text,
      k.status.ai,
      k.dropReason,
    ]);

  it('rewrites a misspelt word, or drops it when the right form is already there', async () => {
    const m = await make(
      spelling({
        'màng pe da nang': 'màng pe đà nẵng',
        'màng pe đổ be tông': 'màng pe đổ bê tông',
      }),
      ['màng pe da nang', 'màng pe đổ be tông', 'màng pe đổ bê tông'],
    );
    await m.service.filter(m.run);
    expect(await rows(m)).toEqual([
      ['màng pe đà nẵng', 'keep', null],
      ['màng pe đổ be tông', 'drop', 'sai_chinh_ta'],
      ['màng pe đổ bê tông', 'keep', null],
    ]);
    const [renamed, wrong] = await m.repo.keywords(m.run);
    expect(renamed.reason).toContain('màng pe da nang');
    expect(wrong.reason).toContain('màng pe đổ bê tông');
  });

  it('ignores a correction that changes a number or rewrites the word', async () => {
    const m = await make(
      spelling({
        'thùng 3 lớp': 'thùng 5 lớp',
        'băng keo trong': 'màng bọc thực phẩm',
      }),
      ['thùng 3 lớp', 'băng keo trong'],
    );
    await m.service.filter(m.run);
    expect((await rows(m)).map((r) => r[0])).toEqual([
      'thùng 3 lớp',
      'băng keo trong',
    ]);
  });

  it('tells the AI which catalog products the seed names', async () => {
    const call = answerAll();
    const m = await make(call, ['hạt giống rẻ']);
    await m.service.filter(m.run);
    expect(call.mock.calls[0][0].vars.san_pham_khop).toBeDefined();
  });

  it('never drops a seed on its own', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khac_nganh',
      groupId: null,
    }));
    const m = await make(call, []);
    await m.repo.addKeywords(m.run, [{ text: 'hạt giống', source: 'seed' }]);
    await m.service.filter(m.run);
    expect(await states(m)).toEqual(['review']);
  });

  it('loses no keyword when the batch stays wrong after 2 fixes', async () => {
    const call = jest.fn((o: Opts) =>
      Promise.resolve({ verdicts: [verdict(idsOf(o)[0])] }),
    );
    const m = await make(call, ['a', 'b']);
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(3);
    expect(await states(m)).toEqual(['review', 'review']);
    expect((await m.repo.run(m.run))!.notes.join(' ')).toContain('cần xem');
  });

  it('fails the run when the AI refuses every call, and keeps the words', async () => {
    const m = await make(
      jest.fn(() => Promise.reject(new LlmError('HTTP', 'claude: hết tiền'))),
      ['a', 'b'],
    );
    await expect(m.service.filter(m.run)).rejects.toThrow('claude: hết tiền');
    expect(await states(m)).toEqual(['review', 'review']);
    expect((await m.repo.run(m.run))!.status).not.toBe('done');
  });

  it('drops a word for a product the company does not sell', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khong_ban_san_pham_nay',
      groupId: null,
    }));
    const m = await make(call, ['hộp giấy kraft']);
    await m.service.filter(m.run);
    expect(await states(m)).toEqual(['drop']);
    expect((await m.repo.keywords(m.run))[0].dropReason).toBe(
      'khong_ban_san_pham_nay',
    );
    expect(call.mock.calls[0][0].vars.san_pham_moi).toBe('tắt');
  });

  it('will not accept that reason when the run looks for new products', async () => {
    const call = answerAll(() => ({
      keep: false,
      dropReason: 'khong_ban_san_pham_nay',
      groupId: null,
    }));
    const m = await make(call, ['hộp giấy kraft'], [], true);
    await m.service.filter(m.run);
    expect(call).toHaveBeenCalledTimes(3);
    expect(call.mock.calls[0][0].vars.san_pham_moi).toBe('bật');
    expect(await states(m)).toEqual(['review']);
  });

  it('filters an early source batch once while AI is still running', async () => {
    let resolve!: (value: { verdicts: object[] }) => void;
    const ai = jest.fn(
      () =>
        new Promise<{ verdicts: object[] }>((r) => {
          resolve = r;
        }),
    );
    const m = await make(ai, []);
    await m.repo.addKeywords(m.run, [{ text: 'từ gợi ý', source: 'suggest' }]);
    const pending = m.service.filterNew(m.run);
    await until(() => ai.mock.calls.length > 0);
    expect(ai).toHaveBeenCalledTimes(1);
    resolve({
      verdicts: [verdict((await m.repo.keywords(m.run))[0].id)],
    });
    await pending;
    await m.service.filter(m.run);
    expect(ai).toHaveBeenCalledTimes(1);
    expect((await m.repo.keywords(m.run))[0].status.ai).toBe('keep');
  });
});

describe('matchingProducts', () => {
  const product = (name: string) => ({
    id: 1,
    name,
    url: 'u',
    groupIds: [1],
    attributes: [],
    description: '',
  });
  it('includes the generic product alias when matching every product word of a seed', () => {
    const names = matchingProducts(
      [
        product('Băng dính in logo'),
        product('Dụng Cụ Cắt Băng Dính'),
        product('Băng dính in logo'),
        product('Hộp carton'),
        product('Băng keo'),
      ],
      ['giá băng dính'],
    );
    expect(names).toEqual([
      'Băng dính in logo',
      'Dụng Cụ Cắt Băng Dính',
      'Băng keo',
    ]);
  });
});

describe('seedFacts', () => {
  const product = (name: string) => ({
    id: 1,
    name,
    url: 'u',
    groupIds: [1],
    attributes: [],
    description: '',
  });
  it('puts products named by a seed first, accents and buying words ignored', () => {
    const facts = seedFacts(
      [
        product('Hộp carton nắp đối'),
        product('Màng PE khổ 50cm'),
        product('Băng keo trong'),
        product('Màng PE đen'),
      ],
      ['giá mang pe'],
    );
    expect(facts.slice(0, 2)).toEqual(['Màng PE khổ 50cm', 'Màng PE đen']);
    expect(facts).toHaveLength(4);
  });
  it('matches whole words only', () => {
    expect(
      seedFacts([product('Hộp in opera'), product('Màng PE')], ['pe'])[0],
    ).toBe('Màng PE');
  });
});

describe('runScope', () => {
  const product = (name: string, group: number) => ({
    id: group,
    name,
    url: 'u',
    groupIds: [group],
    attributes: [],
    description: '',
  });
  const everything = [product('Hộp carton', 16), product('Màng PE', 38)];
  const catalog = {
    groups: () => [
      { id: 16, parentId: 0, name: 'Tất cả sản phẩm', count: 1 },
      { id: 38, parentId: 394, name: 'Màng Pe', count: 1 },
    ],
    products: (id?: number) =>
      id === undefined
        ? everything
        : everything.filter((p) => p.groupIds.includes(id)),
    company: fakeCatalog().company,
  };

  it('reads the site category "Tất cả sản phẩm" as the whole catalog', () => {
    const scope = runScope(catalog, 16);
    expect(scope.whole).toBe(true);
    expect(scope.products).toHaveLength(2);
    expect(scope.groups.map((g) => g.id)).toEqual([16, 38]);
  });

  it('keeps to a group the user picked', () => {
    const scope = runScope(catalog, 38);
    expect(scope.whole).toBe(false);
    expect(scope.products.map((p) => p.name)).toEqual(['Màng PE']);
    expect(scope.groups.map((g) => g.id)).toEqual([38]);
  });
});

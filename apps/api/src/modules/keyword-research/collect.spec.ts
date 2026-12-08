import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { type ExpandInput, expandRules } from './rules/expand.rules';
import { CollectService } from './collect.service';
import { dedupe, normKey } from './keyword';
import { fakeCatalog, memoryRepo } from './testing';

const cfg = loadRuleConfig();

/** Lets the database round trips of a service finish before the test looks. */
const until = async (done: () => boolean) => {
  const deadline = Date.now() + 10_000;
  while (!done() && Date.now() < deadline)
    await new Promise((resolve) => setTimeout(resolve, 1));
};

describe('normKey and dedupe', () => {
  it('ignores accents, case, spacing and unicode form', () => {
    expect(normKey('  Thùng   Carton ')).toBe('thung carton');
    expect(normKey('thùng carton'.normalize('NFD'))).toBe('thung carton');
  });
  it('keeps the accented spelling and the stronger source', () => {
    expect(
      dedupe([
        { text: 'thung carton', source: 'ai' },
        { text: 'thùng carton', source: 'ai' },
      ]),
    ).toEqual([{ text: 'thùng carton', source: 'ai' }]);
    expect(
      dedupe([
        { text: 'thùng carton', source: 'ai' },
        { text: 'thung carton', source: 'seed' },
      ]),
    ).toEqual([{ text: 'thung carton', source: 'seed' }]);
  });
});

const input = (
  texts: string[],
  extra: Partial<ExpandInput> = {},
): ExpandInput => ({
  seed: 'thùng carton',
  variants: texts.map((text) => ({ text, source: 'ai' as const })),
  productFacts: ['Hộp carton 20x15x10cm sóng B', 'Màu sắc: Nâu'],
  deliveryAreas: ['Hải Phòng'],
  competitors: ['Bao Bì ABC'],
  ...extra,
});
const many = Array.from({ length: 51 }, (_, i) => `thùng carton loại ${i}`);
const cases: [string, ExpandInput, boolean][] = [
  ['KW-02', input(['thùng carton']), true],
  [
    'KW-02',
    input([], {
      variants: [{ text: 'a', source: 'doan' as never }],
    }),
    false,
  ],
  ['KW-03', input(['thùng carton sóng B']), true],
  ['KW-03', input(many), false],
  ['KW-03', input(['thùng carton bao bì abc']), false],
  ['KW-04', input(['thùng carton hải phòng', 'thùng carton 3 lớp']), true],
  ['KW-04', input(['thùng carton giá 5000đ']), false],
  ['KW-04', input(['thùng carton khuyến mãi']), false],
  ['KW-04', input(['thùng carton đà nẵng']), false],
  ['KW-05', input(['thùng carton', 'hộp carton']), true],
  ['KW-05', input(['thùng carton', 'thung  carton']), false],
];

describe('expand rules', () => {
  it.each(cases)('%s case %# → passes=%s', async (id, i, ok) => {
    const r = await runRules(
      expandRules.filter((x) => x.id === id),
      i,
      cfg,
    );
    expect([id, r.passed]).toEqual([id, ok]);
  });
});

describe('CollectService', () => {
  const variant = (text: string) => ({ text });
  const make = async (call: jest.Mock, products = fakeCatalog().products) => {
    const { repo } = await memoryRepo();
    const service = new CollectService(repo, { ...fakeCatalog(), products }, {
      call,
    } as never);
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    return { repo, service, run };
  };

  it('saves seeds and good variants, drops what still fails', async () => {
    const call = jest.fn().mockResolvedValue({
      variants: [variant('thùng carton sóng B'), variant('thùng gỗ')],
    });
    const { repo, service, run } = await make(call);
    await service.collect(run);
    expect((await repo.keywords(run)).map((k) => [k.text, k.source])).toEqual([
      ['thùng carton', 'seed'],
      ['thùng carton sóng B', 'ai'],
    ]);
    expect(call).toHaveBeenCalledTimes(3);
    expect((await repo.run(run))!.notes.join(' ')).toContain('thùng gỗ');
    expect((await repo.run(run))!.notes.join(' ')).toMatch(
      /Thời gian: thu thập \d+ giây/,
    );
  });

  it('forbids place names when no delivery area is set', async () => {
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const { service, run } = await make(call);
    await service.collect(run);
    const [[options]] = call.mock.calls as [[{ vars: { khu_vuc: string } }]];
    expect(options.vars.khu_vuc).toContain('không sinh từ theo địa danh');
  });

  it('keeps the run going when the AI call fails', async () => {
    const call = jest.fn().mockRejectedValue(new Error('hết hạn mức'));
    const { repo, service, run } = await make(call);
    await service.collect(run);
    expect(await repo.keywords(run)).toHaveLength(1);
    expect((await repo.run(run))!.notes.join(' ')).toContain('hết hạn mức');
  });

  it('stops when the group has no product (PF-01)', async () => {
    const { service, run } = await make(jest.fn(), () => []);
    await expect(service.collect(run)).rejects.toThrow('PF-01');
  });

  it('tells the AI about new products only when the run asks for them', async () => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const service = new CollectService(repo, fakeCatalog(), { call } as never);
    await service.collect(
      await repo.createRun(['thùng carton'], 36, false, 'dev'),
    );
    await service.collect(
      await repo.createRun(['thùng carton'], 36, false, 'dev', true),
    );
    const flags = call.mock.calls.map(
      (c) => (c[0] as { vars: { san_pham_moi: string } }).vars.san_pham_moi,
    );
    expect(flags).toEqual(['tắt', 'bật']);
  });
});

describe('CollectService with Google Ads ideas', () => {
  const setup = async (ideas: jest.Mock) => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const saved = new Map<string, unknown>();
    const store = {
      read: () => Promise.resolve(undefined),
      write: (k: string, v: unknown) => {
        saved.set(k, v);
        return Promise.resolve();
      },
    };
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      { ideas },
      store,
    );
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    return { repo, service, run, call, saved };
  };

  it('keeps ideas with low or unknown volume', async () => {
    const ideas = jest.fn().mockResolvedValue({
      cost: 0.09,
      ideas: [
        { keyword: 'thùng carton', volume: 2400 },
        { keyword: 'thùng carton hiếm', volume: 5 },
        { keyword: 'không ai tìm', volume: 0 },
        { keyword: 'chưa có số', volume: null },
      ],
    });
    const { repo, service, run, saved } = await setup(ideas);
    await service.collect(run);
    expect(ideas).toHaveBeenCalledWith(['thùng carton']);
    expect(
      (await repo.keywords(run)).map((k) => [k.text, k.source, k.volume]),
    ).toEqual([
      ['thùng carton', 'seed', 2400],
      ['thùng carton hiếm', 'ads', 5],
      ['không ai tìm', 'ads', 0],
      ['chưa có số', 'ads', null],
    ]);
    expect(saved.get('thùng carton hiếm')).toMatchObject({ volume: 5 });
    expect((await repo.run(run))!.notes.join(' ')).toContain('0.09');
  });

  it('keeps AI words someone was seen typing and holds the others', async () => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({
      variants: [{ text: 'thùng carton sóng B' }, { text: 'thùng carton nâu' }],
    });
    const query = jest.fn((q: string) =>
      Promise.resolve({
        google: q === 'thùng carton' ? ['thùng carton 3 lớp'] : [],
        ddg: q.includes('sóng') ? ['thùng carton sóng b hà nội'] : [],
      }),
    );
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      null,
      null,
      { query },
    );
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    await service.collect(run);
    expect(
      (await repo.keywords(run)).map((k) => [
        k.text,
        k.source,
        k.status.ai,
        k.seenIn,
      ]),
    ).toEqual([
      ['thùng carton', 'seed', 'new', []],
      ['thùng carton 3 lớp', 'suggest', 'new', ['google']],
      ['thùng carton sóng B', 'ai', 'new', ['ddg']],
      ['thùng carton nâu', 'ai', 'review', []],
    ]);
  });

  it('falls back to AI variants when the ideas call fails', async () => {
    const ideas = jest
      .fn()
      .mockRejectedValue(new Error('Chưa có DATAFORSEO_LOGIN'));
    const { repo, service, run, call } = await setup(ideas);
    await service.collect(run);
    expect(call).toHaveBeenCalled();
    expect((await repo.run(run))!.notes.join(' ')).toContain(
      'Chưa có DATAFORSEO_LOGIN',
    );
  });

  it('starts AI, suggestions and Ads together and gives AI only the seeds', async () => {
    const { repo } = await memoryRepo();
    let releaseSuggestions!: () => void;
    let releaseAds!: () => void;
    let releaseAi!: () => void;
    const suggestions = new Promise<void>((resolve) => {
      releaseSuggestions = resolve;
    });
    const ads = new Promise<void>((resolve) => {
      releaseAds = resolve;
    });
    const ai = new Promise<void>((resolve) => {
      releaseAi = resolve;
    });
    const started: string[] = [];
    const call = jest.fn((options: { vars: { da_co: string } }) => {
      started.push('ai');
      expect(options.vars.da_co).toBe('thùng carton');
      return ai.then(() => ({ variants: [] }));
    });
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      {
        ideas: jest.fn(async () => {
          started.push('ads');
          await ads;
          return { cost: 0, ideas: [] };
        }),
      },
      null,
      {
        query: jest.fn(async () => {
          started.push('suggestions');
          await suggestions;
          return { google: [], ddg: [] };
        }),
      },
    );
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    const pending = service.collect(run);
    await until(() => started.length >= 3);
    expect(started).toEqual(
      expect.arrayContaining(['ai', 'ads', 'suggestions']),
    );
    releaseSuggestions();
    releaseAds();
    releaseAi();
    await pending;
  });
});

describe('KW-07: AI chỉ được đề xuất đúng chủ đề của từ gốc', () => {
  const rejected = async (seed: string, texts: string[]) => {
    const rule = expandRules.find((r) => r.id === 'KW-07');
    const found = await rule?.check?.(input(texts, { seed }), {} as never);
    return found?.map((f) => f.quote);
  };

  it('rejects other products found on run 17', async () => {
    const off = [
      'băng dính đóng gói',
      'băng keo in logo',
      'dụng cụ cắt băng keo',
      'đóng gói hàng ship cod',
      'màng pet là gì',
    ];
    await expect(rejected('màng pe', off)).resolves.toEqual(off);
  });

  it('keeps variants that still name the product, accents or not', async () => {
    await expect(
      rejected('màng pe', [
        'màng co pe giá sỉ',
        'mang pe quan pallet',
        'cuộn màng bọc hàng pe',
      ]),
    ).resolves.toEqual([]);
  });

  it('ignores buying words in the seed and accepts any of several seeds', async () => {
    await expect(
      rejected('giá thùng carton, mua băng keo', [
        'thùng carton đựng hồ sơ',
        'băng keo trong bản to',
        'màng pe quấn hàng',
      ]),
    ).resolves.toEqual(['màng pe quấn hàng']);
  });
});

describe('CollectService with Keyword Tool ideas', () => {
  const run = async (suggestions: jest.Mock) => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      null,
      null,
      null,
      { suggestions },
    );
    const id = await repo.createRun(['thùng carton'], 36, false, 'dev');
    await service.collect(id);
    return {
      words: (await repo.keywords(id)).map((k) => [k.text, k.volume]),
      notes: (await repo.run(id))!.notes.join(' '),
    };
  };

  it('adds the ideas that name the seed product, with their volume', async () => {
    const { words, notes } = await run(
      jest.fn().mockResolvedValue([
        { text: 'thùng carton chuyển nhà', volume: 480 },
        { text: 'băng keo trong', volume: 900 },
        { text: 'thùng carton đựng hồ sơ', volume: null },
      ]),
    );
    expect(words).toEqual([
      ['thùng carton', null],
      ['thùng carton chuyển nhà', 480],
      ['thùng carton đựng hồ sơ', null],
    ]);
    expect(notes).toContain('Keyword Tool gợi ý 3 từ, giữ 2 từ');
  });

  it('keeps the run going when Keyword Tool fails', async () => {
    const { words, notes } = await run(
      jest.fn().mockRejectedValue(new Error('limit reached')),
    );
    expect(words).toHaveLength(1);
    expect(notes).toContain('limit reached');
  });
});

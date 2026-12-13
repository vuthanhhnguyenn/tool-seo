import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { type ExpandInput, expandRules } from './rules/expand.rules';
import { CollectService } from './collect.service';
import { addsMarks, dedupe, normKey } from './keyword';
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
  ['KW-08', input(['thùng carton giá sỉ', 'thùng carton sóng B']), true],
  [
    'KW-08',
    input([
      'giá thùng carton 3 lớp',
      'giá thùng carton 5 lớp',
      'giá thùng carton nhỏ',
    ]),
    false,
  ],
  [
    'KW-03',
    input(Array.from({ length: 31 }, (_, i) => `thùng carton loại ${i}`)),
    false,
  ],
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

describe('CollectService with search suggestions', () => {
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

  it('asks the supported question forms within the autocomplete cap', async () => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const query = jest.fn(() => Promise.resolve({ google: [], ddg: [] }));
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      null,
      { query },
    );
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    await service.collect(run);
    const asked = query.mock.calls.map((c) => (c as unknown as string[])[0]);
    expect(asked).toEqual([
      'thùng carton',
      'thùng carton giá',
      'thùng carton mua',
      'thùng carton loại',
      'thùng carton là gì',
      'thùng carton loại nào',
    ]);
  });

  it('starts AI and suggestions together and gives AI only the seeds', async () => {
    const { repo } = await memoryRepo();
    let releaseSuggestions!: () => void;
    let releaseAi!: () => void;
    const suggestions = new Promise<void>((resolve) => {
      releaseSuggestions = resolve;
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
    await until(() => started.length >= 2);
    expect(started).toEqual(expect.arrayContaining(['ai', 'suggestions']));
    releaseSuggestions();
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

  it('finishes a seed run when suggestions miss the 15s and 25s deadlines without Serper credits', async () => {
    const run: {
      id: number;
      seeds: string[];
      groupId: number;
      status: string;
      budget: number;
      auto: boolean;
      newProduct: boolean;
      notes: string[];
      error: string | null;
      startedBy: string;
      createdAt: string;
      progress: number;
      progressLabel: string | null;
    } = {
      id: 1,
      seeds: ['thùng carton'],
      groupId: 36,
      status: 'collecting',
      budget: 30,
      auto: false,
      newProduct: false,
      notes: [],
      error: null,
      startedBy: 'dev',
      createdAt: '2026-12-13T00:00:00.000Z',
      progress: 0,
      progressLabel: null,
    };
    type TimerKeyword = {
      id: number;
      text: string;
      source: 'seed' | 'suggest';
      status: { ai: string; edited: null; editedBy: null; editedAt: null };
      [key: string]: unknown;
    };
    const keywords: TimerKeyword[] = [];
    let nextId = 1;
    const repo = {
      run: async () => run,
      progress: async (_id: number, progress: number, progressLabel: string) => {
        run.progress = progress;
        run.progressLabel = progressLabel;
      },
      note: async (_id: number, ...notes: string[]) => { run.notes.push(...notes); },
      setStatus: async (_id: number, status: string) => { run.status = status; },
      keywords: async () => keywords,
      addKeywords: async (
        runId: number,
        items: { text: string; source: 'seed' | 'suggest'; seenIn?: ('google' | 'ddg')[] }[],
        status = 'new',
      ) => {
        for (const item of items) keywords.push({
          id: nextId++, runId, text: item.text, source: item.source,
          status: { ai: status, edited: null, editedBy: null, editedAt: null },
          groupId: { ai: null, edited: null, editedBy: null, editedAt: null },
          clusterId: { ai: null, edited: null, editedBy: null, editedAt: null },
          location: { ai: null, edited: null, editedBy: null, editedAt: null },
          dropReason: null, confidence: null, relevance: null, reason: null,
          volume: null, serpState: 'none', seenIn: item.seenIn ?? [],
          doubtful: false, suggestion: null,
        });
      },
      updateKeyword: async (id: number, patch: Record<string, unknown>) => {
        const keyword = keywords.find((item) => item.id === id);
        if (keyword) Object.assign(keyword, patch);
      },
    } as never;
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const serperBudgets: number[] = [];
    const query = jest.fn((
      _text: string,
      options: { serperBudget: { remaining: number } },
    ) => {
      serperBudgets.push(options.serperBudget.remaining);
      return new Promise<never>(() => {});
    });
    const toolSuggestions = jest.fn(() => new Promise<never>(() => {}));
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      null,
      { query } as never,
      { suggestions: toolSuggestions } as never,
    );
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      let settled = false;
      const pending = service.collect(run.id).finally(() => { settled = true; });
      for (let i = 0; i < 50 && query.mock.calls.length === 0; i++) {
        await Promise.resolve();
        await jest.advanceTimersByTimeAsync(0);
      }
      expect(query).toHaveBeenCalled();
      expect(toolSuggestions).toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(24_999);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await pending;

      expect(run.status).toBe('filtering');
      expect(keywords.map((keyword) => keyword.text)).toContain('thùng carton');
      expect(serperBudgets.length).toBeGreaterThan(0);
      expect(serperBudgets.every((remaining) => remaining === 0)).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('spelling with marks', () => {
  it('knows when one spelling is the other with more marks', () => {
    expect(addsMarks('màng pe đà nẵng', 'màng pe da nang')).toBe(true);
    expect(addsMarks('màng pe da nang', 'màng pe đà nẵng')).toBe(false);
    expect(addsMarks('mua ở đầu', 'mua ở đâu')).toBe(false);
    expect(addsMarks('màng pe', 'màng pe')).toBe(false);
  });

  it('keeps the marked spelling even when the unmarked one came first', async () => {
    const { repo } = await memoryRepo();
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const query = jest.fn((q: string) =>
      Promise.resolve({
        google: q === 'thùng carton' ? ['thùng carton da nang'] : [],
        ddg: q === 'thùng carton' ? ['thùng carton đà nẵng'] : [],
      }),
    );
    const service = new CollectService(
      repo,
      fakeCatalog(),
      { call } as never,
      null,
      { query },
    );
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    await service.collect(run);
    expect((await repo.keywords(run)).map((k) => k.text)).toEqual([
      'thùng carton',
      'thùng carton đà nẵng',
    ]);
  });
});

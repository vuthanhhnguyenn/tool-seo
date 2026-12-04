import { loadRuleConfig } from '../../core/rules/config/rule-config';
import { runRules } from '../../core/rules/engine/runner';
import { type ExpandInput, expandRules } from './rules/expand.rules';
import { CollectService } from './collect.service';
import { dedupe, normKey } from './keyword';
import { fakeCatalog, memoryRepo } from './testing';

const cfg = loadRuleConfig();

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
  variants: texts.map((text) => ({
    text,
    basedOn: 'sóng B',
    source: 'ai' as const,
  })),
  productFacts: ['Hộp carton 20x15x10cm sóng B', 'Màu sắc: Nâu'],
  deliveryAreas: ['Hải Phòng'],
  competitors: ['Bao Bì ABC'],
  ...extra,
});
const many = Array.from({ length: 51 }, (_, i) => `thùng carton loại ${i}`);
const cases: [string, ExpandInput, boolean][] = [
  ['KW-01', input(['thùng carton sóng B']), true],
  [
    'KW-01',
    input([], {
      variants: [{ text: 'thùng nhựa', basedOn: 'nhựa dẻo', source: 'ai' }],
    }),
    false,
  ],
  ['KW-02', input(['thùng carton']), true],
  [
    'KW-02',
    input([], {
      variants: [{ text: 'a', basedOn: 'sóng B', source: 'doan' as never }],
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
  const variant = (text: string, basedOn = 'sóng B') => ({ text, basedOn });
  const make = (call: jest.Mock, products = fakeCatalog().products) => {
    const repo = memoryRepo();
    const service = new CollectService(repo, { ...fakeCatalog(), products }, {
      call,
    } as never);
    const run = repo.createRun(['thùng carton'], 36, false, 'dev');
    return { repo, service, run };
  };

  it('saves seeds and good variants, drops what still fails', async () => {
    const call = jest.fn().mockResolvedValue({
      variants: [variant('thùng carton sóng B'), variant('thùng gỗ', 'gỗ')],
    });
    const { repo, service, run } = make(call);
    await service.collect(run);
    expect(repo.keywords(run).map((k) => [k.text, k.source])).toEqual([
      ['thùng carton', 'seed'],
      ['thùng carton sóng B', 'ai'],
    ]);
    expect(call).toHaveBeenCalledTimes(3);
    expect(repo.run(run)?.notes.join(' ')).toContain('thùng gỗ');
  });

  it('forbids place names when no delivery area is set', async () => {
    const call = jest.fn().mockResolvedValue({ variants: [] });
    const { service, run } = make(call);
    await service.collect(run);
    const [[options]] = call.mock.calls as [[{ vars: { khu_vuc: string } }]];
    expect(options.vars.khu_vuc).toContain('không sinh từ theo địa danh');
  });

  it('keeps the run going when the AI call fails', async () => {
    const call = jest.fn().mockRejectedValue(new Error('hết hạn mức'));
    const { repo, service, run } = make(call);
    await service.collect(run);
    expect(repo.keywords(run)).toHaveLength(1);
    expect(repo.run(run)?.notes.join(' ')).toContain('hết hạn mức');
  });

  it('stops when the group has no product (PF-01)', async () => {
    const { service, run } = make(jest.fn(), () => []);
    await expect(service.collect(run)).rejects.toThrow('PF-01');
  });
});

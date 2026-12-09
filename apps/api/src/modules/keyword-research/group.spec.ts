// The new flow end to end with a fake AI: group first, check the head, keep the guesses.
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

describe('GroupService', () => {
  const keywords = (n: number) =>
    Array.from({ length: n }, (_, i) => `thùng carton ${i + 1}`);

  async function grouped(n: number, call: jest.Mock) {
    const { repo } = await memoryRepo();
    const run = await repo.createRun(['thùng carton'], 36, false, 'dev');
    await repo.addKeywords(
      run,
      keywords(n).map((text) => ({ text, source: 'suggest' as const })),
    );
    for (const k of await repo.keywords(run))
      await repo.updateKeyword(k.id, { status: aiValue('keep' as const) });
    await new GroupService(repo, { call } as never).group(run);
    return { repo, run };
  }

  it('groups at most 300 keywords and notes the rest', async () => {
    const call = jest.fn((o: { vars: { tu_khoa: string } }) => {
      const ids = o.vars.tu_khoa
        .split('\n')
        .map((l) => Number(l.split(':')[0]));
      return Promise.resolve({
        groups: [
          {
            headId: ids[0],
            memberIds: ids,
            name: 'thùng carton',
            intent: 'commercial',
            reason: 'cùng sản phẩm',
          },
        ],
        unsure: [],
      });
    });
    const { repo, run } = await grouped(302, call);
    const sent = call.mock.calls[0][0].vars.tu_khoa;
    expect(sent.split('\n')).toHaveLength(300);
    expect((await repo.run(run))!.notes.join(' ')).toContain(
      '2 từ chưa được gom',
    );
  });

  it('a failed grouping leaves no clusters and a note', async () => {
    const call = jest.fn().mockRejectedValue(new Error('AI hỏng'));
    const { repo, run } = await grouped(3, call);
    expect(await repo.clusters(run)).toEqual([]);
    expect((await repo.run(run))!.notes.join(' ')).toContain(
      'AI không gom cụm được',
    );
  });
});

import { BadRequestException } from '@nestjs/common';
import { SearchController } from './search.controller';
import type { SuggestAnswer } from './suggest.client';

type Answer = (q: string) => SuggestAnswer;
const controller = (answer: Answer) =>
  new SearchController({ query: (q: string) => answer(q) } as never);

describe('SearchController', () => {
  it('merges Google and DuckDuckGo suggestions, keeping order and dropping duplicates', async () => {
    const c = controller((q) =>
      q === 'màng pe'
        ? {
            google: ['màng pe', 'màng pe giá'],
            ddg: ['màng pe', 'màng pe khổ lớn'],
          }
        : { google: null, ddg: null },
    );
    await expect(c.suggest({ queries: ['màng pe'] })).resolves.toEqual({
      suggestions: ['màng pe', 'màng pe giá', 'màng pe khổ lớn'],
    });
  });

  it('keeps the query order when several queries are asked', async () => {
    const c = controller((q) => ({
      google: [`${q} giá`],
      ddg: [`${q} mua`],
    }));
    await expect(
      c.suggest({ queries: ['màng pe', 'băng keo'] }),
    ).resolves.toEqual({
      suggestions: [
        'màng pe giá',
        'màng pe mua',
        'băng keo giá',
        'băng keo mua',
      ],
    });
  });

  it('still answers from the other source when one is unavailable', async () => {
    const c = controller(() => ({ google: null, ddg: ['màng pe'] }));
    await expect(c.suggest({ queries: ['màng pe'] })).resolves.toEqual({
      suggestions: ['màng pe'],
    });
  });

  it('answers with an empty list when both sources are unavailable', async () => {
    const c = controller(() => ({ google: null, ddg: null }));
    await expect(c.suggest({ queries: ['màng pe'] })).resolves.toEqual({
      suggestions: [],
    });
  });

  it('rejects more than six queries with 400', async () => {
    const c = controller(() => ({ google: [], ddg: [] }));
    await expect(
      c.suggest({
        queries: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an empty query list with 400', async () => {
    const c = controller(() => ({ google: [], ddg: [] }));
    await expect(c.suggest({ queries: [] })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

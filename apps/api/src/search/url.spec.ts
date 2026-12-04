import { allocate } from './budget';
import { normalizeUrl, overlap } from './url';

describe('normalizeUrl', () => {
  it('drops protocol, www, query, hash and trailing slash', () => {
    expect(normalizeUrl('HTTPS://www.Hupuna.com/mang-pe/?srsltid=x#a')).toBe(
      'hupuna.com/mang-pe',
    );
    expect(normalizeUrl('http://hupuna.com/mang-pe')).toBe(
      'hupuna.com/mang-pe',
    );
  });
  it('keeps a value that is not a URL without throwing', () => {
    expect(normalizeUrl('không phải url')).toBe('không phải url');
  });
});

describe('overlap', () => {
  it('counts shared pages once', () => {
    expect(
      overlap(
        ['http://a.com/1', 'https://www.a.com/1/', 'https://b.com'],
        ['https://a.com/1?x=1'],
      ),
    ).toBe(1);
  });
  it('only looks at the first 10 unique pages', () => {
    const many = Array.from({ length: 12 }, (_, i) => `https://a.com/${i}`);
    expect(overlap(many, ['https://a.com/11'])).toBe(0);
  });
});

describe('allocate', () => {
  const item = (groupId: number, rank: number) => ({ groupId, rank });
  it('shares the cap between groups in rank order', () => {
    const picked = allocate(
      [item(1, 1), item(1, 2), item(1, 3), item(2, 4)],
      3,
    );
    expect(picked.map((x) => x.rank)).toEqual([1, 4, 2]);
  });
  it('returns nothing for a cap of 0', () => {
    expect(allocate([item(1, 1)], 0)).toEqual([]);
  });
});

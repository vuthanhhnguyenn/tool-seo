import { allocate } from './budget';
import { isMarketplaceOrSocial, normalizeUrl, overlap } from './url';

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

describe('isMarketplaceOrSocial', () => {
  it('flags marketplaces and social sites, including subdomains', () => {
    for (const u of [
      'https://shopee.vn/thung-carton-i.1.2',
      'https://www.lazada.vn/products/x',
      'https://m.facebook.com/groups/1',
      'https://vt.tiktok.com/abc',
      'https://www.youtube.com/watch?v=1',
    ])
      expect([u, isMarketplaceOrSocial(u)]).toEqual([u, true]);
  });

  it('keeps ordinary sites, even with a similar name', () => {
    for (const u of [
      'https://hupuna.com/thung-carton',
      'https://baobishopee.vn/a',
    ])
      expect([u, isMarketplaceOrSocial(u)]).toEqual([u, false]);
  });
});

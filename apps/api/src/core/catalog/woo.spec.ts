import { toPlainText } from './html';
import { descendants, fetchAll, parseApiProduct, parsePost, parseProduct } from './woo';

describe('toPlainText', () => {
  it('drops tags and scripts and decodes entities', () => {
    expect(
      toPlainText('<p>Khổ&nbsp;40cm &#8211; dai</p><script>x()</script>'),
    ).toBe('Khổ 40cm – dai');
  });
});

describe('parseProduct', () => {
  it('keeps names as plain text and leaves missing data empty', () => {
    expect(
      parseProduct({
        id: 1,
        name: 'Hộp &#8211; A',
        permalink: 'u',
        categories: [{ id: 36 }],
        attributes: [],
        description: '',
        prices: { price: '1000' },
      }),
    ).toEqual({
      id: 1,
      name: 'Hộp – A',
      url: 'u',
      groupIds: [36],
      attributes: [],
      description: '',
    });
  });
  it('reads attribute values from terms', () => {
    const p = parseProduct({
      id: 2,
      name: 'B',
      permalink: 'u',
      attributes: [{ name: 'Màu sắc', terms: [{ name: 'Nâu' }] }],
    });
    expect(p.attributes).toEqual([{ name: 'Màu sắc', values: ['Nâu'] }]);
  });
});

describe('parseApiProduct', () => {
  const raw = {
    id: 3,
    name: 'Hộp &#8211; C',
    permalink: 'https://x.test/hop-c',
    status: 'publish',
    price: '5000',
    short_description: '<p>Sóng B</p>',
    categories: [{ id: 36, name: 'Hộp carton', slug: 'hop-carton' }],
    attributes: [{ name: 'Khổ', values: ['40x30x20'] }],
    description: '<p>Giấy kraft</p><table><tr><td>Lớp</td><td>3</td></tr></table>',
    seo: { focus_keyword: 'hộp c', robots: ['index'] },
  };

  it('reads the product API shape: price, short text, focus keyword and table rows', () => {
    expect(parseApiProduct(raw)).toEqual({
      id: 3,
      name: 'Hộp – C',
      url: 'https://x.test/hop-c',
      groupIds: [36],
      attributes: [{ name: 'Khổ', values: ['40x30x20'] }],
      description: 'Giấy kraft\nLớp | 3',
      price: '5000',
      shortDescription: 'Sóng B',
      focusKeyword: 'hộp c',
    });
  });

  it.each(['', '0', 'liên hệ'])('drops the price %j', (price) => {
    expect(parseApiProduct({ ...raw, price })).not.toHaveProperty('price');
  });

  it('has no focus keyword when the plugin sends none', () => {
    expect(parseApiProduct({ ...raw, seo: {} })).not.toHaveProperty(
      'focusKeyword',
    );
    expect(
      parseApiProduct({ ...raw, seo: { focus_keyword: '' } }),
    ).not.toHaveProperty('focusKeyword');
  });

  it('marks a Rank Math noindex product', () => {
    expect(
      parseApiProduct({ ...raw, seo: { robots: ['noindex', 'follow'] } }),
    ).toMatchObject({ id: 3, noindex: true });
  });

  it('accepts a plugin without attributes or robots', () => {
    const p = parseApiProduct({ id: 4, name: 'D', permalink: 'u', seo: {} });
    expect(p.attributes).toEqual([]);
    expect(p).not.toHaveProperty('noindex');
  });
});

describe('parsePost', () => {
  const raw = { id: 1, link: 'https://x.test/post', title: { rendered: 'Bài viết' } };

  it('keeps headings from rendered content without storing the content', () => {
    expect(parsePost({
      ...raw,
      content: { rendered: '<h2>Cách chọn</h2><p>Nội dung</p><h3>Quấn tay</h3>' },
    })).toEqual({
      id: 1,
      title: 'Bài viết',
      url: raw.link,
      summary: '',
      headings: [{ level: 2, text: 'Cách chọn' }, { level: 3, text: 'Quấn tay' }],
    });
  });

  it('omits headings when content is missing or has no headings', () => {
    expect(parsePost(raw)).not.toHaveProperty('headings');
    expect(parsePost({ ...raw, content: { rendered: '<p>Nội dung</p>' } })).not.toHaveProperty('headings');
  });
});

describe('descendants', () => {
  it('includes the group and every level below it', () => {
    const g = (id: number, parentId: number) => ({
      id,
      parentId,
      name: '',
      count: 0,
    });
    const groups = [g(36, 0), g(314, 36), g(70, 314), g(9, 0)];
    expect(descendants(groups, 36).sort((a, b) => a - b)).toEqual([
      36, 70, 314,
    ]);
  });
});

describe('fetchAll', () => {
  const page = (items: unknown, status = 200) =>
    new Response(JSON.stringify(items), {
      status,
      headers: { 'x-wp-totalpages': '2' },
    });

  it('follows every page', async () => {
    const urls: string[] = [];
    const fake = ((u: string) => {
      urls.push(u);
      return Promise.resolve(page([urls.length]));
    }) as unknown as typeof fetch;
    await expect(
      fetchAll('https://x.test', '/wp-json/a', (n) => n as number, fake),
    ).resolves.toEqual([1, 2]);
    expect(urls[1]).toContain('page=2');
    expect(urls[0]).toContain('per_page=100');
  });

  it('reads an items envelope and sends the given headers', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fake = ((url: string, init?: RequestInit) => {
      calls.push({ url, init });
      return Promise.resolve(page({ total: 1, items: [calls.length] }));
    }) as unknown as typeof fetch;
    await expect(
      fetchAll('https://x.test', '/wp-json/b?full=1', (n) => n as number, fake, {
        'X-API-Key': 'secret',
      }),
    ).resolves.toEqual([1, 2]);
    expect(calls[0].url).toContain('full=1');
    expect(calls[0].init?.headers).toEqual({ 'X-API-Key': 'secret' });
  });

  it('rejects on an HTTP error', async () => {
    const fake = (() =>
      Promise.resolve(page({}, 500))) as unknown as typeof fetch;
    await expect(
      fetchAll('https://x.test', '/a', (n) => n, fake),
    ).rejects.toThrow('500');
  });
});

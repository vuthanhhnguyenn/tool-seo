import { matchOutlines } from './match-outlines';
import type { PostHeading } from './post-headings';

const h2 = (...texts: string[]): PostHeading[] =>
  texts.map((text) => ({ level: 2, text }));
const film = h2('Màng PE là gì?', 'Công dụng', 'Cách chọn');
const withH3: PostHeading[] = [...film, { level: 3, text: 'Quấn tay' }];
const post = (id: number, title: string, headings = film) => ({
  id,
  type: 'post' as const,
  title,
  url: 'https://x.test/' + id,
  headings,
});
const titles = (posts: ReturnType<typeof post>[], query: string) =>
  matchOutlines(posts, query).map(({ title }) => title);

describe('matchOutlines', () => {
  it('matches the product, also when the keyword carries common words', () => {
    const posts = [
      post(1, 'Hướng dẫn quấn màng PE tiết kiệm', withH3),
      post(2, 'Phân biệt màng PE và màng PET'),
      post(3, 'Màng bảo vệ nông sản'),
      { ...post(4, 'Màng PE'), type: 'page' as never },
      post(5, 'Màng PE quấn tay', film.slice(0, 2)),
    ];
    const expected = [posts[0].title, posts[1].title];
    expect(titles(posts, 'màng pe')).toEqual(expected);
    expect(titles(posts, 'mua màng pe giá rẻ')).toEqual(expected);
    expect(titles(posts, '  ')).toEqual([]);
  });

  it('leaves out other products, look-alike words and place pages', () => {
    const tube = h2('Ống giấy cuộn màng PE là gì?', 'Thông số', 'Ứng dụng');
    const posts = [
      post(1, 'Ống giấy cuộn màng PE chịu lực', tube),
      post(2, 'Địa chỉ mua màng PE tại Thanh Oai uy tín'),
      post(3, 'Màng PE bọc hàng Hà Nội cho doanh nghiệp'),
      post(4, 'Gợi ý in túi giấy Hải Phòng', h2('Túi giấy', 'Mẫu túi', 'Giá')),
    ];
    expect(titles(posts, 'màng pe')).toEqual([]);
    expect(titles(posts, 'túi niêm phong')).toEqual([]);
  });

  it('ranks by matching words, own headings, H3 and then the newest, up to the limit', () => {
    const richer = [...film, ...h2('Màng PE đen', 'Màng PE trắng')];
    const posts = [
      post(1, 'Màng PE đen'),
      post(2, 'Màng PE', richer),
      post(3, 'Màng PE khổ nhỏ', withH3),
      post(4, 'Cách quấn màng PE'),
      post(5, 'Các loại màng PE'),
    ];
    expect(titles(posts, 'màng pe đen')).toEqual(
      [posts[0], posts[1], posts[2], posts[4]].map(({ title }) => title),
    );
    expect(matchOutlines(posts, 'màng pe đen', 1)).toEqual([
      { title: 'Màng PE đen', url: 'https://x.test/1', headings: film },
    ]);
  });

  it('uses the original words if all query words are common', () => {
    const posts = [
      post(1, 'Giá hộp carton', h2('Giá hộp', 'Mẫu hộp', 'Cách chọn')),
    ];
    expect(titles(posts, 'giá')).toHaveLength(1);
  });
});

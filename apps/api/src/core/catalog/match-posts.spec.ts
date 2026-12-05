import { matchPosts } from './match-posts';

const posts = [
  { title: 'Thùng carton 3 lớp: chọn thế nào', url: '/a' },
  { title: 'Băng keo dán thùng', url: '/b' },
];

describe('matchPosts', () => {
  it('finds titles holding every word of the query, accents ignored', () => {
    expect(matchPosts(posts, 'thung carton')).toEqual([posts[0]]);
    expect(matchPosts(posts, 'Đóng thùng')).toEqual([]);
    expect(matchPosts(posts, 'BANG KEO')).toEqual([posts[1]]);
  });
  it('matches whole words only and answers nothing for an empty query', () => {
    expect(matchPosts(posts, 'car')).toEqual([]);
    expect(matchPosts(posts, '  ')).toEqual([]);
  });
  it('returns at most 10', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      title: 'thùng',
      url: `/${i}`,
    }));
    expect(matchPosts(many, 'thùng')).toHaveLength(10);
  });
});

import { matchLinkTargets } from './match-link-targets';

const posts = [
  {
    title: 'Hộp carton 3 lớp: chọn thế nào',
    url: 'https://x.vn/a/',
    type: 'post',
  },
  { title: 'Băng keo dán thùng', url: 'https://x.vn/b/', type: 'post' },
  { title: 'Liên hệ', url: 'https://x.vn/lien-he/', type: 'page' },
  {
    title: 'Chính sách hộp carton',
    url: 'https://x.vn/chinh-sach-doi-tra/',
    type: 'page',
  },
  { title: 'Hộp carton', url: 'https://x.vn/', type: 'page' },
];
const products = [
  { id: 7, name: 'Hộp carton nắp gài', url: 'https://x.vn/sp/hop-nap-gai/' },
];

describe('matchLinkTargets', () => {
  it('ranks by shared words, accents and case ignored', () => {
    const out = matchLinkTargets(posts, products, ['hop carton nap gai']);
    expect(out.map((t) => t.id)).toEqual(['product:7', 'post:0']);
  });
  it('drops pages with no shared word', () => {
    const out = matchLinkTargets(posts, [], ['bang keo']);
    expect(out.map((t) => t.url)).toEqual(['https://x.vn/b/']);
  });
  it('skips the home page, contact, policy and about pages', () => {
    const out = matchLinkTargets(
      posts,
      [],
      ['hộp carton', 'liên hệ', 'chính sách'],
    );
    expect(out.map((t) => t.url)).toEqual(['https://x.vn/a/']);
  });
  it('skips login and account pages', () => {
    const out = matchLinkTargets(
      [
        { title: 'Đăng nhập hộp carton', url: 'https://x.vn/dang-nhap/' },
        { title: 'Hộp carton account', url: 'https://x.vn/my-account/' },
      ],
      [],
      ['hộp carton'],
    );
    expect(out).toEqual([]);
  });
  it('puts products first on a tie and honours the limit', () => {
    const out = matchLinkTargets(
      [{ title: 'Hộp carton', url: 'https://x.vn/p/', type: 'post' }],
      [{ id: 1, name: 'Hộp carton', url: 'https://x.vn/sp/' }],
      ['hộp carton'],
      1,
    );
    expect(out).toEqual([
      {
        id: 'product:1',
        title: 'Hộp carton',
        url: 'https://x.vn/sp/',
        kind: 'product',
      },
    ]);
  });
  it('returns nothing without terms', () => {
    expect(matchLinkTargets(posts, products, [])).toEqual([]);
    expect(matchLinkTargets(posts, products, ['  '])).toEqual([]);
  });
});

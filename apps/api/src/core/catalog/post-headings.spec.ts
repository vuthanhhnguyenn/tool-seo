import { parseHeadings } from './post-headings';

describe('parseHeadings', () => {
  it('cleans nested HTML, entities, slashes and colons and keeps headings in order', () => {
    const html =
      '<h2 class="x"><strong>Ưu điểm &amp; hạn chế</strong></h2>' +
      '<h3>\\Màng PE bị tuột</h3><h2>Lưu ý:</h2><h3>LƯU Ý</h3>' +
      '<h3> </h3><h2>' +
      'a'.repeat(121) +
      '</h2>';
    expect(parseHeadings(html)).toEqual([
      { level: 2, text: 'Ưu điểm & hạn chế' },
      { level: 3, text: 'Màng PE bị tuột' },
      { level: 2, text: 'Lưu ý' },
    ]);
  });

  it.each(['Câu hỏi thường găp:', 'FAQ về màng PE'])(
    'skips %s and its H3s',
    (faq) => {
      const html =
        '<h2>Giới thiệu</h2><h2>' +
        faq +
        '</h2><h3>Câu hỏi?</h3><h2>Cách chọn</h2><h3>Quấn tay</h3>';
      expect(parseHeadings(html)).toEqual([
        { level: 2, text: 'Giới thiệu' },
        { level: 2, text: 'Cách chọn' },
        { level: 3, text: 'Quấn tay' },
      ]);
    },
  );

  it('returns an empty list without headings and keeps at most 20', () => {
    expect(parseHeadings('<p>Nội dung</p>')).toEqual([]);
    const tags = Array.from({ length: 22 }, (_, i) => '<h2>Mục ' + i + '</h2>');
    const html = tags.join('');
    expect(parseHeadings(html)).toHaveLength(20);
    expect(parseHeadings(html)[19]).toEqual({ level: 2, text: 'Mục 19' });
  });
});

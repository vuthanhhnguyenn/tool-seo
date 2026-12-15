import { toStructuredText } from './html';

describe('toStructuredText', () => {
  it('keeps one line per table row with cells joined by " | "', () => {
    expect(
      toStructuredText(
        '<table><tr><th>Khổ</th><td>40x30</td></tr><tr><td>Lớp</td><td>3</td></tr></table>',
      ),
    ).toBe('Khổ | 40x30\nLớp | 3');
  });

  it('breaks lines at paragraphs, line breaks and list items', () => {
    expect(
      toStructuredText('<p>A</p><p>B<br>C</p><ul><li>x</li><li>y</li></ul>'),
    ).toBe('A\nB\nC\nx\ny');
  });

  it('drops scripts and decodes entities', () => {
    expect(
      toStructuredText('<script>x()</script><p>Khổ&nbsp;40 &#8211; dai</p>'),
    ).toBe('Khổ 40 – dai');
  });

  it('collapses blank lines and trims every line', () => {
    expect(toStructuredText('<p>  A  </p>\n\n\n<p></p><div> B </div>')).toBe(
      'A\nB',
    );
  });
});

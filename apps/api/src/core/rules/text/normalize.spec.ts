import {
  containsPhrase,
  nfc,
  normalizeNumbers,
  sentences,
  words,
} from './normalize';

describe('normalize', () => {
  it('nfc makes NFD and NFC equal', () =>
    expect(nfc('to\u0301m la\u0323i')).toBe(nfc('tóm lại')));
  it('words counts syllables and strips punctuation', () =>
    expect(words('Màng PE, quấn tay!')).toEqual(['Màng', 'PE', 'quấn', 'tay']));
  it('sentences ignores decimal dots', () =>
    expect(sentences('Dày 0.5 mm. Rộng 50 cm.')).toHaveLength(2));
  it('sentences splits on ! ? and ellipsis', () =>
    expect(sentences('Bền không? Rất bền! Vậy… Hết.')).toHaveLength(4));
  it('normalizeNumbers canonicalises', () =>
    expect(normalizeNumbers('dày 0,5 mm, cuộn 1.000 m, 17 micron')).toEqual([
      '0.5mm',
      '1000m',
      '17µm',
    ]));
  it('normalizeNumbers keeps bare numbers', () =>
    expect(normalizeNumbers('khổ 50')).toEqual(['50']));
  it('containsPhrase ignores case and NFD', () =>
    expect(containsPhrase('To\u0301m la\u0323i, ...', 'tóm lại')).toBe(true));
  it('containsPhrase is whole-word', () => {
    expect(containsPhrase('nhất định', 'nhất định là')).toBe(false);
    expect(containsPhrase('thống nhất', 'nhất')).toBe(true);
    expect(containsPhrase('thốngnhất', 'nhất')).toBe(false);
  });
});

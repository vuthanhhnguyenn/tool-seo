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

describe('normalizeNumbers on real article text', () => {
  it('does not take the next Vietnamese word for a unit', () =>
    expect(normalizeNumbers('cỡ 52x36x12 hay 64 cao, 3 la đủ')).toEqual([
      '52',
      '36',
      '12',
      '64',
      '3',
    ]));
  it('reads a size written AxBxC the same with or without its unit', () =>
    expect(normalizeNumbers('thùng 60x50x50 cm và 40×30×30cm')).toEqual([
      '60',
      '50',
      '50',
      '40',
      '30',
      '30',
    ]));
  it('keeps the units it knows', () =>
    expect(normalizeNumbers('50 cm, 15 kg, 20%, 5 m')).toEqual([
      '50cm',
      '15kg',
      '20%',
      '5m',
    ]));
});

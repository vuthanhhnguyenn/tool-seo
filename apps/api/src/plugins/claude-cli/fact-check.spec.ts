import { applyFixes, unsupported } from './fact-check';

const SOURCE = 'Khổ (cm) | 20 | 30\nĐộ dày 17 mic\nGiá 12.000đ';
const fix = (cu: string, moi: string) => JSON.stringify([{ cu, moi }]);

describe('fact check of a finished article', () => {
  it('lists only measures the data never mentions', () => {
    expect(
      unsupported('Khổ 20–30 cm, dày 17 micron, giá 12000 đồng.', SOURCE),
    ).toEqual([]);
    expect(unsupported('Chịu 1,5 kg, dày 60 mic, 2 bước.', SOURCE)).toEqual([
      '1,5 kg',
      '60 mic',
    ]);
  });

  it('applies a correction that is clear and backed by the data', () => {
    const text = 'Màng dày 60 mic. Xem [màng](https://h/a).';
    expect(
      applyFixes(
        text,
        `Đây:\n${fix('Màng dày 60 mic.', 'Màng dày 17 mic.')}`,
        SOURCE,
      ),
    ).toEqual({ text: 'Màng dày 17 mic. Xem [màng](https://h/a).', count: 1 });
    for (const answer of [
      fix('Màng dày 60 mic.', 'Màng dày 99 mic.'),
      fix('Xem [màng](https://h/a).', 'Xem màng.'),
      fix('Không có câu này.', 'Câu mới.'),
      'không phải JSON',
      '[]',
    ])
      expect(applyFixes(text, answer, SOURCE).count).toBe(0);
  });
});

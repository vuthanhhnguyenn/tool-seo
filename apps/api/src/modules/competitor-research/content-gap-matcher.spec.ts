import { matchHupunaContent } from './content-gap-matcher';

describe('content-gap-matcher', () => {
  const hupunaEntries = [
    {
      title: 'Hộp carton nắp đối (RSC) là gì? Quy cách và cách chọn',
      url: 'https://hupuna.com/hop-carton-nap-doi/',
    },
    {
      title: 'Băng dính trong đóng hàng 48mm giá sỉ',
      url: 'https://hupuna.com/bang-dinh-trong/',
    },
    {
      title: 'Hộp giấy đựng mỹ phẩm trong suốt cao cấp',
      url: 'https://hupuna.com/hop-giay-my-pham/',
    },
    {
      title: 'Màng PE quấn pallet 2.4kg lõi 500g',
      url: 'https://hupuna.com/mang-pe-quan-pallet/',
    },
  ];

  it('detects covered matches including exact phrases and packaging synonyms (keo <-> dinh)', () => {
    const exact = matchHupunaContent('hộp carton nắp đối', hupunaEntries);
    expect(exact.status).toBe('covered');
    expect(exact.covered).toBe(true);
    expect(exact.matchedUrl).toBe('https://hupuna.com/hop-carton-nap-doi/');
    expect(exact.matchScore).toBeGreaterThanOrEqual(72);

    const synonym = matchHupunaContent('băng keo trong đóng hàng', hupunaEntries);
    expect(synonym.status).toBe('covered');
    expect(synonym.covered).toBe(true);
    expect(synonym.matchedUrl).toBe('https://hupuna.com/bang-dinh-trong/');
  });

  it('detects partial coverage when Hupuna has a related post that lacks specific sub-angle', () => {
    const partial = matchHupunaContent(
      'hộp carton nắp đối 5 lớp chống thấm xuất khẩu',
      hupunaEntries,
    );
    expect(partial.status).toBe('partial');
    expect(partial.covered).toBe(false);
    expect(partial.matchedUrl).toBe('https://hupuna.com/hop-carton-nap-doi/');
    expect(partial.matchScore).toBeGreaterThanOrEqual(42);
    expect(partial.matchScore).toBeLessThan(72);
  });

  it('detects missing topics and guards head noun against unrelated modifier overlap', () => {
    const missing = matchHupunaContent('túi xốp hơi chống sốc', hupunaEntries);
    expect(missing.status).toBe('missing');
    expect(missing.covered).toBe(false);
    expect(missing.matchedUrl).toBeNull();

    // Shares "trong" with "Hộp giấy... trong suốt" but different head noun -> must NOT match
    const noFalseMatch = matchHupunaContent('băng keo trong suốt 2 mặt', [
      hupunaEntries[2],
    ]);
    expect(noFalseMatch.status).toBe('missing');
    expect(noFalseMatch.covered).toBe(false);
  });
});

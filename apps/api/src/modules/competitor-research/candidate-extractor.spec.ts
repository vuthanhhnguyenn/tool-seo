import {
  extractKeywordCandidates,
  normalizeCandidateKey,
} from './candidate-extractor';

describe('candidate-extractor', () => {
  it('normalizes accented, unaccented and numbered phrases to the same key', () => {
    expect(normalizeCandidateKey('1. Hộp carton đóng hàng!')).toBe(
      'hop carton dong hang',
    );
    expect(normalizeCandidateKey('hop carton dong hang')).toBe(
      'hop carton dong hang',
    );
  });

  it('extracts sourced candidates, merges near-duplicates, skips irrelevant pages and never fabricates metrics', () => {
    const result = extractKeywordCandidates({
      seedKeyword: 'hộp carton đóng hàng',
      paa: ['hộp carton đóng hàng giá bao nhiêu'],
      pages: [
        {
          id: 1,
          url: 'https://rival.vn/blog/hop-carton',
          domain: 'rival.vn',
          title: 'Hộp carton đóng hàng giá rẻ | Rival Packaging',
          snippet: null,
          h1: 'Hộp carton đóng hàng',
          position: 1,
          crawlError: null,
          kind: 'news_blog',
          intent: 'informational',
          sections: [
            { tag: 'h2', text: '1. Cách chọn kích thước hộp carton' },
            { tag: 'h2', text: 'Liên hệ' }, // boilerplate -> filtered
          ],
        },
        {
          id: 2,
          url: 'https://rival2.vn/hop-carton-dong-hang',
          domain: 'rival2.vn',
          title: 'Hop carton dong hang',
          snippet: null,
          h1: 'Cách chọn kích thước hộp carton',
          position: 2,
          crawlError: null,
          kind: 'product',
          intent: 'transactional',
          sections: [],
        },
        {
          id: 3,
          url: 'https://topcv.vn/tuyen-dung-dong-goi',
          domain: 'topcv.vn',
          title: 'Tuyển dụng nhân viên kho hộp carton',
          snippet: null,
          h1: 'Tuyển dụng nhân viên kho hộp carton',
          position: 3,
          crawlError: null,
          kind: 'irrelevant',
          intent: null,
          sections: [{ tag: 'h2', text: 'Mô tả công việc nhân viên kho' }],
        },
      ],
      domainKeywords: [
        {
          keyword: 'thùng carton chuyển nhà',
          rankGroup: 4,
          rankAbsolute: 5,
          searchVolume: 1200,
          url: 'https://rival.vn/thung-carton-chuyen-nha',
          title: 'Thùng carton chuyển nhà giá sỉ',
          provider: 'dataforseo',
          fetchedAt: '2026-12-05T00:00:00.000Z',
        },
      ],
    });

    const byKey = new Map(result.map((c) => [c.normalizedKey, c]));

    // Seed merged with both accented & unaccented page hits
    const seed = byKey.get('hop carton dong hang');
    expect(seed).toBeDefined();
    expect(seed!.evidence.length).toBeGreaterThanOrEqual(3);
    expect(seed!.metrics).toEqual([]); // No API metric -> empty, never fabricated

    // Numbered heading merged with unnumbered H1
    const size = byKey.get('cach chon kich thuoc hop carton');
    expect(size).toBeDefined();
    expect(size!.evidence.length).toBe(2);

    // Boilerplate & irrelevant pages excluded
    expect(byKey.has('lien he')).toBe(false);
    expect(byKey.has('mo ta cong viec nhan vien kho')).toBe(false);

    // DataForSEO keyword preserves real metrics + provider + fetchedAt
    const moving = byKey.get('thung carton chuyen nha');
    expect(moving).toBeDefined();
    expect(moving!.metrics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: 'search_volume',
          value: 1200,
          provider: 'dataforseo',
          fetchedAt: '2026-12-05T00:00:00.000Z',
        }),
        expect.objectContaining({
          name: 'rank_group',
          value: 4,
          provider: 'dataforseo',
        }),
      ]),
    );
  });
});

import type { DraftDoc } from '@seo/shared';
import { fitResult } from './fit-result';
import { applyEdits, imageContent, streamResult } from './tool-runner';

const doc: DraftDoc = {
  draft: {
    title: 'Băng dính trong',
    h1: 'Băng dính trong',
    meta: 'Mô tả',
    slug: 'bang-dinh-trong',
    focusKeyword: 'băng dính trong',
    secondary: {},
    intro: 'Cuộn dày 40 micron.',
    sections: [
      {
        heading: 'Chọn khổ',
        level: 2,
        text: 'Khổ 5 cm. Khổ 5 cm.',
        sourceIds: [],
      },
    ],
    claims: [],
  },
  faq: [{ question: 'Có bền không?', answer: 'Có.' }],
  incomplete: [],
  links: [],
};

describe('applyEdits', () => {
  it('replaces exact text anywhere in the article and leaves the original alone', () => {
    const next = applyEdits(doc, [
      { find: '40 micron', replace: '$& là 45 micron' },
      { find: 'Có.', replace: 'Có, nếu dán lên bề mặt khô.' },
    ]);
    expect(next.draft.intro).toBe('Cuộn dày $& là 45 micron.');
    expect(next.faq[0].answer).toBe('Có, nếu dán lên bề mặt khô.');
    expect(doc.draft.intro).toBe('Cuộn dày 40 micron.');
  });

  it('refuses text that is missing or found twice', () => {
    expect(() => applyEdits(doc, [{ find: 'không có', replace: '' }])).toThrow(
      'Không thấy',
    );
    expect(() => applyEdits(doc, [{ find: 'Khổ 5 cm', replace: 'x' }])).toThrow(
      '2 lần',
    );
  });
});

describe('streamResult', () => {
  it('keeps the end of a stream and turns its error into one Claude can read', () => {
    expect(
      streamResult(
        'event: status\ndata: {"step":"a"}\n\nevent: done\ndata: {"versionId":7}\n\n',
      ),
    ).toEqual({ ok: true, versionId: 7 });
    expect(() =>
      streamResult('event: error\ndata: {"message":"Hết hạn mức"}\n\n'),
    ).toThrow('Hết hạn mức');
    expect(() => streamResult('event: status\ndata: {}\n\n')).toThrow(
      'dừng trước khi xong',
    );
  });
});

describe('fitResult', () => {
  it('leaves short data alone and says when it cut long data', () => {
    expect(fitResult({ a: 1 })).toBe('{"a":1}');
    const long = fitResult(
      Array.from({ length: 500 }, (_, i) => ({ id: i, text: 'x'.repeat(900) })),
    );
    expect(long.length).toBeLessThan(46_000);
    expect(long).toContain('đã cắt');
    expect(long).toContain('"id":0');
  });
});

describe('imageContent', () => {
  it('names each picture and says which could not be opened', () => {
    expect(
      imageContent({
        images: [
          { url: 'https://a/1.jpg', mimeType: 'image/jpeg', data: 'eA==' },
          { url: 'https://a/2.jpg', error: 'HTTP 403' },
        ],
      }),
    ).toEqual([
      { type: 'text', text: 'https://a/1.jpg' },
      { type: 'image', data: 'eA==', mimeType: 'image/jpeg' },
      { type: 'text', text: 'https://a/2.jpg: không xem được (HTTP 403)' },
    ]);
  });
});

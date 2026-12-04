import { parsePlannerCsv } from './planner-csv';

const utf16 = (s: string) =>
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(s, 'utf16le')]);

describe('parsePlannerCsv', () => {
  it('reads the UTF-16 tab export with title lines above the header', () => {
    const file = utf16(
      'Keyword Stats\n2026\nKeyword\tCurrency\tAvg. monthly searches\nthùng carton\tVND\t1K – 10K\nhộp ship\tVND\t\n',
    );
    expect(parsePlannerCsv(file)).toEqual([
      { keyword: 'thùng carton', volume: 5500 },
      { keyword: 'hộp ship', volume: null },
    ]);
  });
  it('reads a UTF-8 comma file with quotes and plain numbers', () => {
    const file = Buffer.from(
      'Keyword,Avg. monthly searches\n"hộp, giấy","1,900"\nthùng,10 - 100\n',
    );
    expect(parsePlannerCsv(file)).toEqual([
      { keyword: 'hộp, giấy', volume: 1900 },
      { keyword: 'thùng', volume: 55 },
    ]);
  });
  it('explains a file without a Keyword column', () => {
    expect(() => parsePlannerCsv(Buffer.from('a,b\n1,2'))).toThrow('Keyword');
  });
});

import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import { type ArticleCheckInput, sourceRules } from './source.rules';

const cfg = loadRuleConfig();

function input(
  over: {
    text?: string;
    facts?: string;
    catalogText?: string;
    focusKeyword?: string;
  } = {},
): ArticleCheckInput {
  return {
    draft: {
      title: over.focusKeyword ?? 'Thùng carton',
      meta: '',
      slug: 'thung-carton',
      focusKeyword: over.focusKeyword ?? 'thùng carton',
      secondary: {},
      intro: '',
      sections: [{ heading: 'Thông số', level: 2, text: over.text ?? '' }],
    },
    outline: undefined,
    facts: over.facts ?? '',
    catalogText: over.catalogText ?? '',
    terms: [[]],
    longTail: [],
    competitorTexts: [],
  };
}
const report = (i: ArticleCheckInput) => runRules(sourceRules, i, cfg);

describe('source rules: allowed by the user facts and the reference catalog', () => {
  it('G-01 blocks a commitment unless the facts carry it', async () => {
    const flagged = await report(
      input({ text: 'Hupuna miễn phí giao hàng toàn quốc.' }),
    );
    expect(flagged.passed).toBe(false);
    expect(flagged.findings).toEqual([
      expect.objectContaining({ ruleId: 'G-01', level: 'H' }),
    ]);
    const ok = await report(
      input({
        text: 'Hupuna miễn phí giao hàng toàn quốc.',
        facts: 'Miễn phí giao hàng toàn quốc cho đơn từ 500.000đ.',
      }),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'G-01')).toEqual([]);
  });

  it('WR-29 warns about safety claims the facts or catalog do not back', async () => {
    const flagged = await report(
      input({ text: 'Thùng này không độc hại, an toàn thực phẩm.' }),
    );
    expect(flagged.passed).toBe(true);
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-29', level: 'W' }),
    );
    const ok = await report(
      input({
        text: 'Thùng này không độc hại, an toàn thực phẩm.',
        catalogText: 'Thùng đạt chuẩn an toàn thực phẩm, không độc hại.',
      }),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'WR-29')).toEqual([]);
  });

  it('WR-21 warns about customer stories outside the facts', async () => {
    const flagged = await report(
      input({ text: 'Nhiều khách hàng đã đổi sang loại này.' }),
    );
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-21', level: 'W' }),
    );
    const ok = await report(
      input({
        text: 'Nhiều khách hàng đã đổi sang loại này.',
        facts: 'Nhiều khách hàng của Hupuna đã đổi sang thùng 5 lớp.',
      }),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'WR-21')).toEqual([]);
  });

  it('WR-26 warns about estimates the facts or catalog do not carry', async () => {
    const flagged = await report(
      input({ text: 'Một cuộn thường khoảng vài trăm mét.' }),
    );
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-26', level: 'W' }),
    );
    const ok = await report(
      input({
        text: 'Một cuộn thường khoảng vài trăm mét.',
        catalogText: 'Một cuộn màng thường khoảng vài trăm mét.',
      }),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'WR-26')).toEqual([]);
  });

  it('WR-60 blocks a price unless the facts carry it', async () => {
    const flagged = await report(input({ text: 'Giá 25.000đ một cuộn.' }));
    expect(flagged.passed).toBe(false);
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-60', level: 'H' }),
    );
    const withFacts = await report(
      input({
        text: 'Giá 25.000đ một cuộn.',
        facts: 'Giá bán 25.000đ một cuộn.',
      }),
    );
    expect(withFacts.findings.filter((f) => f.ruleId === 'WR-60')).toEqual([]);
    const bare = await report(input({ text: 'Giá 25000 cho cuộn nhỏ.' }));
    expect(
      bare.findings.filter((f) => f.ruleId === 'WR-60').length,
    ).toBeGreaterThan(0);
  });

  it.each([
    'Ví dụ với số giả định, cuộn A giá 20.000đ, dài 100m. Cuộn A là 20.000 ÷ 100 = **200đ/m**.',
    'Giả sử mỗi thùng hết 1,5m, cuộn A tốn 300đ.',
  ])('WR-60 lets a worked example pass: %s', async (text) => {
    expect(await ids(text, 'WR-60')).toEqual([]);
  });

  it.each([
    'Cuộn A là 20.000 ÷ 100 = 200đ/m.',
    'Ví dụ với số giả định, cuộn A giá 20.000đ. Cuộn A là 20.000 ÷ 100 = 900đ/m.',
    'Ví dụ với số giả định, cuộn A giá 20.000đ. Hupuna bán cuộn này giá 35.000đ.',
  ])('WR-60 still blocks a price from nowhere: %s', async (text) => {
    expect(await ids(text, 'WR-60')).not.toEqual([]);
  });

  it('WR-61 blocks claims about Hupuna unless the facts say them', async () => {
    const first = await report(
      input({ text: 'Hupuna là đơn vị hàng đầu về bao bì.' }),
    );
    expect(first.passed).toBe(false);
    expect(first.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-61', level: 'H' }),
    );
    const second = await report(
      input({ text: 'Hupuna có 10 năm kinh nghiệm trong ngành.' }),
    );
    expect(second.passed).toBe(false);
    expect(second.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-61', level: 'H' }),
    );
    const okSuperlative = await report(
      input({
        text: 'Hupuna là đơn vị hàng đầu về bao bì.',
        facts: 'Hupuna là đơn vị hàng đầu về bao bì tại Hà Nội.',
      }),
    );
    expect(okSuperlative.findings.filter((f) => f.ruleId === 'WR-61')).toEqual(
      [],
    );
    const okYears = await report(
      input({
        text: 'Hupuna có 10 năm kinh nghiệm trong ngành.',
        facts: 'Hupuna có 10 năm kinh nghiệm sản xuất bao bì.',
      }),
    );
    expect(okYears.findings.filter((f) => f.ruleId === 'WR-61')).toEqual([]);
    const notAboutHupuna = await report(
      input({ text: 'Đơn vị hàng đầu sẽ ưu tiên thùng 5 lớp.' }),
    );
    expect(notAboutHupuna.findings.filter((f) => f.ruleId === 'WR-61')).toEqual(
      [],
    );
  });

  it('WR-62 highlights numbers with units the catalog does not carry', async () => {
    const flagged = await report(
      input({ text: 'Thùng dày 5 mm nên chọn loại sóng B.' }),
    );
    expect(flagged.passed).toBe(true);
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-62', level: 'W' }),
    );
    const ok = await report(
      input({
        text: 'Thùng dày 5 mm nên chọn loại sóng B.',
        catalogText: 'Thùng carton dày 5 mm, 3 lớp, sóng B.',
      }),
    );
    expect(ok.findings.filter((f) => f.ruleId === 'WR-62')).toEqual([]);
    const quiet = await report(
      input({ text: 'Thùng 3 lớp là đủ. Dài cần 25 + 2 + 2 = 29 cm.' }),
    );
    expect(quiet.findings.filter((f) => f.ruleId === 'WR-62')).toEqual([]);
    const twice = await report(
      input({ text: 'Thùng dày 5 mm. Loại dày 5 mm cứng hơn.' }),
    );
    expect(twice.findings.filter((f) => f.ruleId === 'WR-62')).toHaveLength(1);
    const okFacts = await report(
      input({
        text: 'Thùng dày 5 mm nên chọn loại sóng B.',
        facts: 'Độ dày thùng: 5 mm.',
      }),
    );
    expect(okFacts.findings.filter((f) => f.ruleId === 'WR-62')).toEqual([]);
  });

  it('WR-85 highlights percentages and ranges the catalog and facts do not carry', async () => {
    const text = 'Màng dẻo khi kéo giãn 150–200% mà không đứt.';
    const flagged = await report(input({ text }));
    expect(flagged.passed).toBe(true);
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({
        ruleId: 'WR-85',
        level: 'W',
        message: expect.stringContaining('"150%", "200%"'),
      }),
    );
    for (const backing of [
      { catalogText: 'Màng kéo giãn 150% đến 200%.' },
      { facts: 'Độ kéo giãn: 150% - 200%.' },
    ])
      expect(
        (await report(input({ text, ...backing }))).findings.filter(
          (f) => f.ruleId === 'WR-85',
        ),
      ).toEqual([]);
    const none = await report(input({ text: 'Thùng carton dày 5 mm.' }));
    expect(none.findings.filter((f) => f.ruleId === 'WR-85')).toEqual([]);
  });

  it('WR-92 lists each standard or legal code once and says whether a read page has it', async () => {
    const text =
      'Hộp giấy theo QCVN 12-1:2011/BYT và Nghị định 08/2022/NĐ-CP. QCVN 12-1 dành cho bao bì nhựa. Mã FEFCO 0201 là thùng thường.';
    const found = async (more: object) =>
      (await report({ ...input({ text }), ...more })).findings.filter(
        (f) => f.ruleId === 'WR-92',
      );
    const [only, ...rest] = await found({});
    expect(rest).toEqual([]);
    expect(only.level).toBe('W');
    expect(only.message).toContain('chưa thấy trong nguồn');
    expect(only.message).toContain(
      '"QCVN 12-1:2011/BYT", "Nghị định 08/2022/NĐ-CP"',
    );
    const [read] = await found({
      readingText:
        'QCVN 12-1:2011/BYT áp dụng cho nhựa. Nghị định số 08/2022/NĐ-CP',
    });
    expect(read.message).toContain('có trong nguồn đã đọc');
    expect(
      await found({ facts: 'Đạt QCVN 12-1:2011/BYT, Nghị định 08/2022/NĐ-CP' }),
    ).toEqual([]);
  });

  it('WR-62 says whether a read page has the figure, without allowing it', async () => {
    const at = async (readingText: string) =>
      (
        await report({ ...input({ text: 'Màng dày 23 micron.' }), readingText })
      ).findings.find((f) => f.ruleId === 'WR-62')?.message;
    expect(await at('Film 23 mic')).toContain('có trong nguồn đã đọc');
    expect(await at('Film 17 mic')).toContain('chưa thấy trong nguồn');
  });

  it('WR-86 blocks a per-box order threshold in an article about another product', async () => {
    const text =
      'Hupuna áp dụng cho đơn hàng từ trên 300 hộp hoặc khi cần độ dày khác biệt.';
    const flagged = await report(
      input({ text, focusKeyword: 'màng PE quấn pallet bằng tay' }),
    );
    expect(flagged.passed).toBe(false);
    expect(flagged.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-86', level: 'H' }),
    );
    // "phù hợp" is not "hộp"
    expect(
      (await report(input({ text, focusKeyword: 'màng PE phù hợp' }))).passed,
    ).toBe(false);
    for (const focusKeyword of [
      'thùng carton',
      'hộp giấy cứng',
      'box packaging',
    ])
      expect(
        (await report(input({ text, focusKeyword }))).findings.filter(
          (f) => f.ruleId === 'WR-86',
        ),
      ).toEqual([]);
    const other = await report(
      input({
        text: 'Đơn từ 20 cuộn được giao trong ngày.',
        focusKeyword: 'màng PE quấn pallet bằng tay',
      }),
    );
    expect(other.findings.filter((f) => f.ruleId === 'WR-86')).toEqual([]);
  });

  it('G-01 takes commitments from the facts only, never from the catalog', async () => {
    const r = await report(
      input({
        text: 'Cuộn này bảo hành 12 tháng.',
        catalogText: 'Sản phẩm bảo hành 12 tháng.',
      }),
    );
    expect(r.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'G-01', level: 'H' }),
    );
  });

  const ids = async (text: string, id: string) =>
    (await report(input({ text }))).findings.filter((f) => f.ruleId === id);

  it.each([
    'Sản phẩm được đánh giá 5 sao.',
    'Có thể đánh giá 3 tiêu chí khi chọn.',
    'Màng chịu 5 nghìn lần kéo.',
    'Xưởng cần 2 triệu sản phẩm mỗi năm.',
  ])('WR-60 does not read a count as a price: %s', async (text) => {
    expect(await ids(text, 'WR-60')).toEqual([]);
  });

  it.each([
    'Giá 25000 một cuộn.',
    'Chỉ 15k một cuộn.',
    'Tổng cộng 3 triệu đồng.',
    'Giá từ 2 triệu.',
  ])('WR-60 still reads a price: %s', async (text) => {
    expect(await ids(text, 'WR-60')).not.toEqual([]);
  });

  it.each([
    'Hupuna có kho rộng 2.000 m2.',
    'Nhà máy của Hupuna đặt tại Hà Nội.',
    'Hupuna đạt chứng nhận ISO 9001.',
    'Tổng kho Hupuna luôn đủ hàng.',
    'Hupuna sở hữu hệ thống kho trải khắp miền Bắc.',
  ])('WR-61 blocks owning a place or certificate: %s', async (text) => {
    expect(await ids(text, 'WR-61')).not.toEqual([]);
  });

  it.each([
    'Hupuna khuyên bạn cất băng keo trong kho khô ráo.',
    'Thùng của Hupuna giúp xếp kho gọn hơn.',
    'Hupuna giao thùng tới nhà máy của bạn.',
    'Hupuna gợi ý kiểm tra chứng nhận của nhà cung cấp giấy.',
    'Hupuna có khoảng vài mẫu để bạn chọn.',
    'Trong bài này, Hupuna đi qua kinh nghiệm tối ưu chi phí bao bì.',
    'Bài viết dưới đây, Hupuna đi qua kinh nghiệm chọn mua bao bì tối ưu.',
  ])('WR-61 lets an ordinary mention pass: %s', async (text) => {
    expect(await ids(text, 'WR-61')).toEqual([]);
  });

  it('the removed source rules are gone', () => {
    const ids = sourceRules.map((r) => r.id);
    for (const id of [
      'WR-02',
      'WR-15',
      'WR-20',
      'WR-22',
      'WR-37',
      'G-02',
      'G-10',
    ])
      expect(ids).not.toContain(id);
  });
});

describe('WR-61 also reads quality sales phrases about Hupuna', () => {
  it('blocks "Hupuna mang đến túi chất lượng cao vượt trội" without facts', async () => {
    const r = await report(
      input({ text: 'Hupuna mang đến túi chất lượng cao vượt trội.' }),
    );
    expect(r.findings).toContainEqual(
      expect.objectContaining({ ruleId: 'WR-61', level: 'H' }),
    );
  });
  it('lets "đặc biệt" about Hupuna pass', async () => {
    const r = await report(
      input({ text: 'Hupuna đặc biệt lưu ý khâu đóng gói.' }),
    );
    expect(r.findings.filter((f) => f.ruleId === 'WR-61')).toEqual([]);
  });
});

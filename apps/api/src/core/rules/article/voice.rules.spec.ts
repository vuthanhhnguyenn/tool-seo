import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import type { ArticleSection } from './article.type';
import type { ArticleCheckInput } from './structure.rules';
import { voiceRules } from './voice.rules';

const cfg = loadRuleConfig();

function input(intro: string, sections: ArticleSection[]): ArticleCheckInput {
  return {
    draft: {
      title: 'Túi giấy đựng quà Tết',
      meta: '',
      slug: 'tui-giay',
      focusKeyword: 'túi giấy đựng quà Tết',
      secondary: {},
      intro,
      sections,
    },
    facts: '',
    catalogText: '',
    terms: [[]],
    longTail: [],
    competitorTexts: [],
  };
}
const one = (text: string) =>
  input('', [{ heading: 'Chọn túi', level: 2, text }]);
const run = async (id: string, i: ArticleCheckInput) =>
  (
    await runRules(
      voiceRules.filter((r) => r.id === id),
      i,
      cfg,
    )
  ).findings;

const filler =
  'Hộp carton dày 3 lớp đựng được hàng nặng. Đo hộp theo dài, rộng, cao trước khi đặt. ';
const pad = ' Đo hộp trước khi chọn cỡ túi cho bộ quà.'.repeat(6);
const PAPERS = ['Ivory', 'Couche', 'Duplex', 'Kraft', 'Bristol', 'Offset'];
const paragraphsWith = (n: number, every: boolean) =>
  Array.from({ length: n }, (_, k) =>
    every || k === 0
      ? `Túi giấy đựng quà Tết số ${k} có quai dây dù.${pad}`
      : `Giấy ${PAPERS[k]} dùng cho mẫu ${k}, mặt in số ${k}, quai loại ${k}.`.repeat(
          5,
        ),
  ).join('\n\n');
const steady = Array.from(
  { length: 6 },
  (_, k) =>
    `Mẫu túi số ${k} dùng giấy Ivory định lượng cao và quai dây dù chắc chắn cho quà biếu Tết.`,
).join(' ');
const varied = [
  'Đo hộp trước.',
  'Ghi số đo theo thứ tự dài, rộng và cao, tính theo chiều bạn sẽ đặt hộp vào miệng túi.',
  'Rồi so với túi.',
  'Nếu miệng túi nhỏ hơn hộp thì bỏ cỡ đó, kể cả khi lòng túi đủ chỗ.',
  'Thử xách một lần.',
  'Quai lỏng hoặc đáy võng nghĩa là túi chưa hợp với bộ quà.',
].join(' ');

const linkLead = 'Nếu cần so sánh rõ hơn, bạn có thể đọc hướng dẫn phân biệt carton 3 lớp và 5 lớp.';
const cartonA1 = 'Thùng carton A1 còn gọi là thùng carton thường hoặc thùng mì tôm, có cấu tạo gồm hai đáy và bốn cạnh gấp ở mỗi đáy.';

it('WR-78 detects the leaked sourcing instruction from article 49', async () => {
  const leak = 'Kích thước 10x10x10 của hộp carton 3 lớp không thể áp dụng cho hộp 5 lớp, vì quy cách chỉ thuộc đúng dòng sản phẩm được nêu.';
  expect(await run('WR-78', one(leak))).toHaveLength(1);
  expect(await run('WR-78', one('Chọn hộp 3 lớp theo kích thước đã đo của sản phẩm.'))).toEqual([]);
  expect(await run('WR-78', { ...one('Nên đo hàng trước.'), faq: [{
    question: 'Chọn cỡ nào?', answer: 'Không dùng quy cách của dòng này cho dòng khác.',
  }] })).toHaveLength(1);
});

it('WR-83 flags the isolated link lead from article 49, with its whole sentence as the quote', async () => {
  expect(await run('WR-83', one(cartonA1 + '\n\n ' + linkLead)))
    .toEqual([expect.objectContaining({ quote: linkLead })]);
  expect(await run('WR-83', one('Đo chiều dài. Ghi lại chiều rộng. ' + linkLead))).toEqual([]);
  expect(await run('WR-83', one('| ' + linkLead + ' |\n\n- Đọc thêm về carton.\n\nBạn có thể xem thêm ảnh.'))).toHaveLength(1);
});

it('WR-84 flags the A1 FAQ that repeats article 49, but accepts a new question', async () => {
  const duplicate = {
    question: 'Thùng carton A1 còn được gọi là thùng gì?',
    answer: 'Thùng carton A1 còn được gọi là thùng carton thường hoặc thùng mì tôm. Tên gọi này chỉ dạng hộp có hai đáy và bốn cạnh gấp ở mỗi đáy. Khi chọn, bạn cần đối chiếu thêm số lớp và kích thước của đúng mẫu A1 với loại hàng cần đóng.',
  };
  const storage = {
    question: 'Bảo quản thùng ra sao?',
    answer: 'Kê kiện lên pallet khô, chừa khoảng thoáng quanh kiện và kê xa tường để tránh hơi ẩm.',
  };
  expect(await run('WR-84', { ...one(cartonA1), faq: [duplicate, storage] }))
    .toEqual([expect.objectContaining({ quote: duplicate.question, message: 'Câu mở đầu của FAQ lặp lại nội dung thân bài' })]);
});

describe('voice rules', () => {
  it.each([
    ['WR-75', one(paragraphsWith(6, true)), true],
    ['WR-75', one(paragraphsWith(6, false)), false],
    ['WR-75', one(paragraphsWith(3, true)), false],
    [
      'WR-76',
      one(filler.repeat(30) + 'Chọn túi dày, giúp quà chắc hơn. '.repeat(3)),
      true,
    ],
    [
      'WR-76',
      one(filler.repeat(30) + 'Chọn túi dày, giúp quà chắc hơn.'),
      false,
    ],
    ['WR-77', one(steady), true],
    ['WR-77', one(varied), false],
    [
      'WR-77',
      one('| a | b |\n'.repeat(6) + 'Bảng trên so hai loại. Chọn theo hộp.'),
      false,
    ],
    ['WR-78', one('Một tài liệu ghi 210 gsm.'), true],
    ['WR-78', one('Định lượng giấy là [CẦN BỔ SUNG: định lượng giấy].'), false],
  ] as [string, ArticleCheckInput, boolean][])(
    '%s case %# → findings=%s',
    async (id, i, expected) => {
      expect([id, (await run(id, i)).length > 0]).toEqual([id, expected]);
    },
  );

  it('WR-75 stays quiet on a short article and ignores placeholders', async () => {
    const shortText = Array.from(
      { length: 6 },
      () => 'Túi giấy đựng quà Tết có quai.',
    ).join('\n\n');
    expect(await run('WR-75', one(shortText))).toEqual([]);
    const placeholders = Array.from({ length: 6 }, (_, k) =>
      `Mẫu ${PAPERS[k]} số ${k} có giá [CẦN BỔ SUNG: giá bán lẻ hiện tại], dày ${k} lớp, in ${k} màu. `.repeat(
        5,
      ),
    ).join('\n\n');
    expect(await run('WR-75', one(placeholders))).toEqual([]);
  });

  it('WR-75 flags a repeated 4-word phrase that is not a keyword', async () => {
    const text = Array.from(
      { length: 6 },
      (_, k) => `Đoạn ${k}: bạn nên kiểm tra kỹ quai túi trước khi giao.${pad}`,
    ).join('\n\n');
    const f = await run('WR-75', input('', [{ heading: 'A', level: 2, text }]));
    expect(f.length).toBe(1);
    expect(f[0].level).toBe('W');
  });
});

test.each([
  ['Xốp nổ có bóng khí đường kính 60 cm.', 1],
  ['Cuộn bóng khí khổ 60 cm.', 0],
  ['Bóng khí đường kính 1 cm.', 0],
])('WR-80 kiểm tra %s', async (text, count) => {
  expect(await run('WR-80', one(text))).toHaveLength(count);
});

test.each([
  ['Túi giấy đựng quà Tết là túi làm từ giấy, dùng để đựng quà Tết.', 1],
  ['Túi giấy đựng quà Tết là loại túi Kraft hoặc Ivory 250 gsm có quai.', 0],
  ['Túi giấy đựng quà Tết là túi giấy đựng quà Tết làm từ Kraft.', 0],
])('WR-81 kiểm tra %s', async (text, count) => {
  expect(await run('WR-81', one(text))).toHaveLength(count);
});

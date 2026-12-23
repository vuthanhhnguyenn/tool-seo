import { loadRuleConfig } from '../config/rule-config';
import { runRules } from '../engine/runner';
import { onpageRules } from './onpage.rules';
import { type ArticleCheckInput, structureRules } from './structure.rules';

type Over = Partial<ArticleCheckInput['draft']> & {
  text?: string;
  mustCover?: string[];
  faq?: ArticleCheckInput['faq'];
};
function input({
  text = '',
  mustCover,
  faq,
  ...draft
}: Over): ArticleCheckInput {
  const heading = 'Cách chọn băng dính trong';
  return {
    draft: {
      title: 'Băng dính trong: cách chọn khổ và chiều dài cuộn phù hợp',
      meta: `Băng dính trong ${'a'.repeat(110)}`,
      slug: 'bang-dinh-trong',
      focusKeyword: 'băng dính trong',
      secondary: {},
      intro: 'Mở bài.',
      sections: [{ heading, level: 2, text }],
      ...draft,
    },
    outline: mustCover
      ? ({
          sections: [{ heading, level: 2, targetWords: 100, mustCover }],
        } as unknown as ArticleCheckInput['outline'])
      : undefined,
    faq,
    facts: '',
    catalogText: '',
    terms: [[]],
    longTail: [],
    competitorTexts: [],
  };
}
const run = async (id: string, over: Over) =>
  (
    await runRules(
      [...onpageRules, ...structureRules].filter((r) => r.id === id),
      input(over),
      loadRuleConfig(),
    )
  ).findings;
const long = (n: number) => Array.from({ length: n }, () => 'từ').join(' ');

describe('onpage rules', () => {
  const cases: [string, Over, number][] = [
    ['WR-87', { text: 'Mục cha: Khổ cuộn là thông số đầu tiên.' }, 1],
    ['WR-87', { text: '**Mục cha:** Khổ cuộn.' }, 1],
    ['WR-87', { faq: [{ question: 'q', answer: 'Phải nói: có.' }] }, 1],
    ['WR-87', { text: 'Danh mục cha: hộp giấy. Độ dài: 50 m.' }, 0],
    [
      'WR-88',
      {
        text: 'Bạn nên xem giá trước.',
        mustCover: ['Lõi giấy 3mm nhẹ hơn lõi thạch cao'],
      },
      1,
    ],
    [
      'WR-88',
      {
        text: 'Lõi giấy nhẹ, còn thạch cao nặng hơn.',
        mustCover: ['Lõi giấy 3mm nhẹ hơn lõi thạch cao'],
      },
      0,
    ],
    [
      'WR-88',
      {
        text: 'Bạn nên xem giá trước.',
        mustCover: ['Không nêu kênh liên hệ hay thời gian giao hàng trong bài'],
      },
      0,
    ],
    ['WR-89', {}, 0],
    ['WR-89', { title: 'Mua hàng' }, 2],
    ['WR-89', { meta: 'Ngắn' }, 2],
    ['WR-89', { slug: 'keo' }, 1],
    ['WR-90', { text: 'Bạn chuẩn bị kích thước D × R × C.' }, 1],
    ['WR-90', { text: 'Bạn chuẩn bị D×R×C.', focusKeyword: 'thùng carton' }, 0],
    ['WR-91', { text: long(121) }, 1],
    ['WR-91', { text: `- ${long(121)}` }, 0],
    [
      'WR-24',
      { faq: [{ question: 'q', answer: 'Giá [CẦN BỔ SUNG: giá].' }] },
      1,
    ],
  ];
  it.each(cases)('%s %j', async (id, over, n) => {
    expect(await run(id, over)).toHaveLength(n);
  });
});

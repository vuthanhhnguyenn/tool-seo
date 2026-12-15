import { inputFrom, summarize } from '../../../scripts/rules-noise';
import type { Finding } from './engine/types';

const finding = (ruleId: string, quote?: string): Finding =>
  ({ ruleId, level: 'W', message: 'Cảnh báo', quote });

it('counts distinct articles and all occurrences of each rule', () => {
  expect(summarize([
    { articleId: 49, findings: [finding('WR-50', 'carton'), finding('WR-50')] },
    { articleId: 50, findings: [finding('WR-65'), finding('WR-50', 'hộp giấy')] },
  ])).toEqual([
    { ruleId: 'WR-50', articles: 2, occurrences: 3, quote: 'carton' },
    { ruleId: 'WR-65', articles: 1, occurrences: 1, quote: '' },
  ]);
});

it('maps a saved draft and outline to the article rule input', () => {
  const section = { heading: 'Carton là gì?', level: 2, text: 'Tấm carton', goal: 'Định nghĩa',
    terms: ['lớp sóng'], secondary: [], targetWords: 120 };
  const metadata = { meta: '', slug: 'carton', focusKeyword: 'carton', sections: [section] };
  const draft = { ...metadata, title: 'Carton', intro: 'Hộp carton', secondary: {} };
  const links = [{ sectionIndex: -1, anchor: 'Hộp carton', url: '/hop-carton', kind: 'internal' }];
  const outline = { ...metadata, titles: ['Carton', '', ''], faq: [] };
  expect(inputFrom({ facts: 'Dữ kiện' }, { content: { draft, links } }, {
    content: { outline, brief: { keywordSet: { longTail: [{ keyword: 'tấm carton 5 lớp' }] } } },
  })).toMatchObject({
    facts: 'Dữ kiện', catalogText: '', terms: [['lớp sóng']], longTail: ['tấm carton 5 lớp'],
    links, competitorTexts: [], outline: { sections: [{ angle: 'Định nghĩa' }] },
  });
});

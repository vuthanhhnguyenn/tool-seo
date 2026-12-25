import { sharedTopics } from './shared-topics';

const topic = (text: string, ...sites: string[]) => ({
  topic: text,
  normalizedTopic: 'x',
  pageCount: sites.length,
  sourceUrls: sites.map((site) => `https://${site}/trang`),
});

describe('sharedTopics', () => {
  it('keeps the headings that two sites share, without their number', () => {
    expect(
      sharedTopics(
        [
          topic('2.1 Thùng carton 3 lớp.', 'a.vn', 'b.vn'),
          topic('Chi nhánh Cà Mau', 'a.vn', 'a.vn', 'www.a.vn'),
          topic('Thùng carton', 'a.vn', 'b.vn'),
        ],
        'thùng carton',
      ),
    ).toEqual(['Thùng carton 3 lớp']);
  });

  it('leaves out page menus, company names and pieces of a heading', () => {
    const both = ['a.vn', 'b.vn'];
    expect(
      sharedTopics(
        [
          topic('Sản phẩm đã xem', ...both),
          topic('Câu hỏi thường gặp:', ...both),
          topic('THƯỜNG ĐƯỢC MUA CÙNG', ...both),
          topic('✅ Công ty TNHH bao bì Tiến Phát', ...both),
          topic('x', ...both),
        ],
        'thùng carton',
      ),
    ).toEqual([]);
  });

  it('stops at twelve topics', () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      topic(`Mẫu hộp kiểu ${i}`, 'a.vn', 'b.vn'),
    );
    expect(sharedTopics(many, 'hộp')).toHaveLength(12);
  });
});

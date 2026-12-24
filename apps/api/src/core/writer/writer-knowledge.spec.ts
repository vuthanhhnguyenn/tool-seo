import { WriterKnowledge } from './writer-knowledge';

const env = { WRITER_URL: 'http://writer', API_KEY: 'k' } as never;
const topics = (answers: Record<string, object | null>) =>
  jest.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
    const { keyword } = JSON.parse(String(init?.body)) as { keyword: string };
    const answer = answers[keyword];
    return Promise.resolve(
      answer
        ? Response.json({ sense: '', productUrls: [], ...answer })
        : new Response('', { status: 500 }),
    );
  });

describe('WriterKnowledge', () => {
  afterEach(() => jest.restoreAllMocks());

  it('tells the research steps what was confirmed and that the product is new', async () => {
    topics({ 'khay giấy': { listed: false, confirmed: 'Khay từ giấy cứng.' } });
    const note = await new WriterKnowledge(env).note('khay giấy');
    expect(note).toContain('Khay từ giấy cứng.');
    expect(note).toContain('sản phẩm mới');
  });

  it('says nothing about a listed product, an older Writer or one that is down', async () => {
    topics({ 'thùng carton': { listed: true }, cũ: {}, hỏng: null });
    const knowledge = new WriterKnowledge(env);
    for (const keyword of ['thùng carton', 'cũ', 'hỏng', ' '])
      expect(await knowledge.note(keyword)).toBe('');
  });

  it('calls a run new only when the catalog has none of its products', async () => {
    topics({ a: { listed: false }, b: { listed: true }, c: null });
    const knowledge = new WriterKnowledge(env);
    expect(await knowledge.allNew(['a'])).toBe(true);
    expect(await knowledge.allNew(['a', 'b'])).toBe(false);
    expect(await knowledge.allNew(['c'])).toBe(false);
  });
});

import { KeywordToolClient, type KeywordToolStore } from './keywordtool.client';

const memory = (): KeywordToolStore => {
  const held = new Map<string, unknown>();
  return {
    read: (key) => Promise.resolve(held.get(key) as never),
    write: (key, value) => {
      held.set(key, value);
      return Promise.resolve();
    },
  };
};

const sse = (body: object) =>
  new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, {
    headers: { 'mcp-session-id': 's1' },
  });
const answer = (data: object[]) => ({
  result: {
    content: [{ type: 'text', text: JSON.stringify({ success: true, data }) }],
  },
});
const server = (last: object) =>
  jest.fn((_url: unknown, init?: RequestInit) => {
    const { method } = JSON.parse(init!.body as string) as { method: string };
    return Promise.resolve(
      sse(method === 'tools/call' ? last : { result: {} }),
    );
  });

describe('KeywordToolClient', () => {
  it('asks Google Vietnam and returns words with the volumes it has', async () => {
    const fetcher = server(
      answer([
        { string: 'màng pe', volume: 3600 },
        { string: 'màng pe là gì', metrics_status: 'requires Pro' },
      ]),
    );
    const client = new KeywordToolClient('https://mcp.test', memory(), fetcher);
    await expect(client.suggestions('màng pe')).resolves.toEqual([
      { text: 'màng pe', volume: 3600 },
      { text: 'màng pe là gì', volume: null },
    ]);
    const call = JSON.parse(fetcher.mock.calls[2][1]!.body as string) as {
      params: { arguments: object };
    };
    expect(call.params.arguments).toEqual({
      keyword: 'màng pe',
      platform: 'google',
      country: 'Vietnam',
      language: 'Vietnamese',
      limit: 300,
    });
  });

  it('does not spend the daily quota twice on the same seed', async () => {
    const fetcher = server(answer([{ string: 'màng pe' }]));
    const client = new KeywordToolClient('https://mcp.test', memory(), fetcher);
    await client.suggestions('màng pe');
    await client.suggestions('màng pe');
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('throws what the server says when the call fails', async () => {
    const fetcher = server({
      result: {
        isError: true,
        content: [{ type: 'text', text: 'limit reached' }],
      },
    });
    const client = new KeywordToolClient('https://mcp.test', memory(), fetcher);
    await expect(client.suggestions('màng pe')).rejects.toThrow(
      'limit reached',
    );
  });
});

// Google autocomplete ideas from keywordtool.io through its MCP server (guest
// access: 60 calls an hour, 120 a day, volume on the first 5 words only).
const WEEK = 7 * 24 * 60 * 60 * 1000;
const MAX_DEADLINE_REQUEST_MS = 5000;

export type KeywordIdea = { text: string; volume: number | null };
export type KeywordToolStore = {
  read(
    key: string,
  ): Promise<{ ideas: KeywordIdea[]; fetchedAt: string } | undefined>;
  write(
    key: string,
    value: { ideas: KeywordIdea[]; fetchedAt: string },
  ): Promise<void>;
};

type RpcAnswer = {
  result?: { isError?: boolean; content?: { text?: string }[] };
  error?: { message?: string };
};

export class KeywordToolClient {
  constructor(
    private readonly url: string,
    private readonly store: KeywordToolStore,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  async suggestions(seed: string, deadlineAt?: number): Promise<KeywordIdea[]> {
    const key = `kwtool:${seed.toLowerCase()}`;
    const held = await this.store.read(key);
    if (held && Date.now() - Date.parse(held.fetchedAt) < WEEK)
      return held.ideas;
    const ideas = await this.ask(seed, deadlineAt);
    await this.store.write(key, { ideas, fetchedAt: new Date().toISOString() });
    return ideas;
  }

  private async ask(seed: string, deadlineAt?: number): Promise<KeywordIdea[]> {
    let session: string | null = null;
    const send = async (body: object): Promise<string> => {
      const remaining =
        deadlineAt === undefined ? 20_000 : deadlineAt - Date.now();
      if (remaining <= 0)
        throw new Error('Keyword Tool hết thời gian thu thập');
      const response = await this.fetcher(this.url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(session ? { 'mcp-session-id': session } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', ...body }),
        signal: AbortSignal.timeout(
          deadlineAt === undefined
            ? 20_000
            : Math.min(MAX_DEADLINE_REQUEST_MS, remaining),
        ),
      });
      if (!response.ok) throw new Error(`Keyword Tool trả ${response.status}`);
      session = response.headers.get('mcp-session-id') ?? session;
      return response.text();
    };
    await send({
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'seo-tool', version: '1.0' },
      },
    });
    await send({ method: 'notifications/initialized' });
    const text = await send({
      id: 2,
      method: 'tools/call',
      params: {
        name: 'keywordtool-suggestions-guest',
        arguments: {
          keyword: seed,
          platform: 'google',
          country: 'Vietnam',
          language: 'Vietnamese',
          limit: 100,
        },
      },
    });
    // The server answers as plain JSON or as one server-sent event.
    const data = text.startsWith('{')
      ? text
      : text
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5))
          .pop();
    const answer = JSON.parse(data ?? '{}') as RpcAnswer;
    const content = answer.result?.content?.[0]?.text;
    if (answer.error || answer.result?.isError || !content)
      throw new Error(
        answer.error?.message ?? content ?? 'Keyword Tool không trả kết quả',
      );
    const body = JSON.parse(content) as {
      data?: { string?: string; volume?: number }[];
    };
    return (body.data ?? []).flatMap((row) =>
      row.string ? [{ text: row.string, volume: row.volume ?? null }] : [],
    );
  }
}

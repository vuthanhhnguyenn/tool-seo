import { AnthropicProvider } from './anthropic.provider';
import type { LlmRequest, ProviderConfig } from './llm.type';

const cfg: ProviderConfig = {
  name: 'claude',
  baseUrl: 'https://example.test',
  apiKey: 'sk-secret',
  models: {
    write: 'm-write',
    lite: 'm-lite',
    cluster: 'm-cluster',
    plan: 'm-plan',
    judge: 'm-judge',
  },
  rpm: 100,
};
const req: LlmRequest = {
  tier: 'lite',
  system: 'he thong',
  prompt: 'noi dung',
  schemaName: 'doan_van',
  jsonSchema: { type: 'object' },
  temperature: 0,
  maxOutputTokens: 100,
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status });
const toolUse = {
  content: [
    { type: 'tool_use', name: 'doan_van', input: { doan: 'xin chào' } },
  ],
  stop_reason: 'tool_use',
  usage: { input_tokens: 5, output_tokens: 7 },
};
const make = (...replies: Response[]) => {
  const fetchImpl = jest.fn<Promise<Response>, [string, RequestInit]>();
  for (const r of replies) fetchImpl.mockResolvedValueOnce(r);
  const provider = new AnthropicProvider(
    cfg,
    fetchImpl as unknown as typeof fetch,
    () => Promise.resolve(),
  );
  return { provider, fetchImpl };
};

describe('AnthropicProvider', () => {
  it('forces the schema tool and returns its input as JSON text', async () => {
    const { provider, fetchImpl } = make(reply(200, toolUse));
    const r = await provider.generate(req);
    expect(JSON.parse(r.text)).toEqual({ doan: 'xin chào' });
    expect(r).toMatchObject({
      model: 'claude/m-lite',
      inputTokens: 5,
      outputTokens: 7,
    });
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://example.test/v1/messages');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer sk-secret' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      model: 'm-lite',
      system: 'he thong',
      tools: [{ name: 'doan_van', input_schema: { type: 'object' } }],
      tool_choice: { type: 'tool', name: 'doan_van' },
    });
  });

  it('is EMPTY without a tool_use block and SCHEMA when cut off', async () => {
    const text = { content: [{ type: 'text', text: 'hi' }] };
    await expect(
      make(reply(200, text)).provider.generate(req),
    ).rejects.toMatchObject({ code: 'EMPTY' });
    const cut = { ...toolUse, stop_reason: 'max_tokens' };
    await expect(
      make(reply(200, cut)).provider.generate(req),
    ).rejects.toMatchObject({ code: 'SCHEMA' });
  });

  it('retries 429 then gives RATE_LIMITED', async () => {
    const ok = make(reply(429, {}), reply(200, toolUse));
    await expect(ok.provider.generate(req)).resolves.toBeDefined();
    const bad = make(reply(429, {}), reply(429, {}), reply(429, {}));
    await expect(bad.provider.generate(req)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });

  it('maps HTTP errors and network timeouts to HTTP without leaking the key', async () => {
    const { provider } = make(
      reply(401, { error: { message: 'bad sk-secret' } }),
    );
    const err = (await provider
      .generate(req)
      .catch((e: unknown) => e)) as Error;
    expect(err).toMatchObject({ code: 'HTTP' });
    expect(err.message).not.toContain('sk-secret');

    const down = make();
    down.fetchImpl.mockRejectedValue(new Error('timeout'));
    await expect(down.provider.generate(req)).rejects.toMatchObject({
      code: 'HTTP',
    });
  });
});

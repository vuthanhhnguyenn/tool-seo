import { OpenAiCompatProvider } from './openai-compat.provider';
import { loadEnv } from '../config/env';
import { providersFromEnv } from './providers.config';
import type { LlmRequest, ProviderConfig } from './llm.type';

const KEY = 'gsk_secret_key_value_123456';
const cfg: ProviderConfig = {
  name: 'groq',
  baseUrl: 'https://api.groq.com/openai/v1',
  apiKey: KEY,
  models: {
    write: 'openai/gpt-oss-120b',
    lite: 'openai/gpt-oss-20b',
    cluster: 'openai/gpt-oss-120b',
    plan: 'm-plan',
    judge: 'm-judge',
  },
  rpm: 1000,
  tpm: 1_000_000,
};
const req: LlmRequest = {
  tier: 'lite',
  system: 's',
  prompt: 'p',
  schemaName: 'out',
  jsonSchema: { type: 'object' },
  temperature: 0,
  maxOutputTokens: 100,
};
const ok = (content: string, headers: Record<string, string> = {}) =>
  new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 5, completion_tokens: 3 },
    }),
    { status: 200, headers },
  );

function fakeFetch(responses: Response[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return responses.shift()!;
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const sleeps: number[] = [];
const sleep = async (ms: number) => {
  sleeps.push(ms);
};
beforeEach(() => (sleeps.length = 0));

describe('OpenAiCompatProvider', () => {
  it('includes the schema in 9Router instructions and sends the configured effort', async () => {
    const [router] = providersFromEnv(
      loadEnv({
        API_KEY: 'k'.repeat(32),
        MONGODB_URI: 'mongodb://test',
        OPENCODE_API_KEY: KEY,
        OPENCODE_MODEL_TEXT: 'tool-seo-gpt',
        OPENCODE_9ROUTER_EFFORT: 'low',
      }),
    );
    const f = fakeFetch([ok('{}')]);
    await new OpenAiCompatProvider(router, f.impl, sleep).generate(req);
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body.reasoning_effort).toBe('low');
    expect(body.messages[0].content).toContain(JSON.stringify(req.jsonSchema));
  });

  it('sends Bearer key in header and strict json_schema', async () => {
    const f = fakeFetch([ok('{"a":1}')]);
    const r = await new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req);
    expect(f.calls[0].url).toBe(
      'https://api.groq.com/openai/v1/chat/completions',
    );
    expect(f.calls[0].url).not.toContain(KEY);
    expect(
      (f.calls[0].init.headers as Record<string, string>).Authorization,
    ).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(f.calls[0].init.body));
    expect(body.response_format).toEqual({
      type: 'json_schema',
      json_schema: { name: 'out', strict: true, schema: { type: 'object' } },
    });
    expect(body.model).toBe('openai/gpt-oss-20b');
    expect(r).toMatchObject({
      text: '{"a":1}',
      model: 'groq/openai/gpt-oss-20b',
      inputTokens: 5,
      outputTokens: 3,
    });
  });
  it('adds extraBody for OpenRouter', async () => {
    const f = fakeFetch([ok('{}')]);
    await new OpenAiCompatProvider(
      {
        ...cfg,
        name: 'openrouter',
        extraBody: { provider: { require_parameters: true } },
      },
      f.impl,
      sleep,
    ).generate(req);
    expect(JSON.parse(String(f.calls[0].init.body)).provider).toEqual({
      require_parameters: true,
    });
  });
  it('sends the extra headers a provider asks for', async () => {
    const f = fakeFetch([ok('{}')]);
    await new OpenAiCompatProvider(
      {
        ...cfg,
        name: 'opencode',
        headers: { 'x-opencode-session': 's-1' },
        thinkingHeadroom: 3000,
      },
      f.impl,
      sleep,
    ).generate(req);
    expect(f.calls[0].init.headers).toMatchObject({
      'x-opencode-session': 's-1',
      Authorization: `Bearer ${KEY}`,
    });
    expect(JSON.parse(String(f.calls[0].init.body))).toMatchObject({
      max_completion_tokens: 3100,
    });
  });

  it('honours retry-after on 429 then succeeds', async () => {
    const f = fakeFetch([
      new Response('{}', { status: 429, headers: { 'retry-after': '7' } }),
      ok('{}'),
    ]);
    await new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req);
    expect(sleeps).toContain(7000);
  });
  it('gives RATE_LIMITED after 3 x 429', async () => {
    const f = fakeFetch(
      [0, 1, 2, 3].map(() => new Response('{}', { status: 429 })),
    );
    await expect(
      new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
  it('maps schema 400 to SCHEMA', async () => {
    const f = fakeFetch([
      new Response(
        '{"error":{"message":"output does not match the expected schema"}}',
        { status: 400 },
      ),
    ]);
    await expect(
      new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req),
    ).rejects.toMatchObject({ code: 'SCHEMA' });
  });
  it('maps groq json_validate_failed to SCHEMA', async () => {
    const f = fakeFetch([
      new Response(
        '{"error":{"code":"json_validate_failed","message":"Failed"}}',
        { status: 400 },
      ),
    ]);
    await expect(
      new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req),
    ).rejects.toMatchObject({ code: 'SCHEMA' });
  });
  it('maps empty content to EMPTY', async () => {
    const f = fakeFetch([ok('')]);
    await expect(
      new OpenAiCompatProvider(cfg, f.impl, sleep).generate(req),
    ).rejects.toMatchObject({ code: 'EMPTY' });
  });
  it('maps 500 to HTTP and never leaks the key', async () => {
    const f = fakeFetch([new Response(`boom ${KEY}`, { status: 500 })]);
    const err = await new OpenAiCompatProvider(cfg, f.impl, sleep)
      .generate(req)
      .catch((e: Error) => e);
    expect(err).toMatchObject({ code: 'HTTP' });
    expect(String((err as Error).message)).not.toContain(KEY);
  });
});

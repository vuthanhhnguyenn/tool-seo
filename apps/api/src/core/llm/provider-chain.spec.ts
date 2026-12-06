import { ProviderChain } from './provider-chain';
import { LlmError, type LlmProvider, type LlmRequest } from './llm.type';
import { providersFromEnv } from './providers.config';
import { loadEnv } from '../config/env';

const req = { tier: 'write' } as LlmRequest;
const p = (fn: () => Promise<string>): LlmProvider & { n: number } => {
  const o = {
    n: 0,
    generate: async () => {
      o.n++;
      return { text: await fn(), model: 'm' };
    },
  };
  return o;
};

describe('ProviderChain', () => {
  it('moves to the next provider on RATE_LIMITED', async () => {
    const a = p(async () => {
      throw new LlmError('RATE_LIMITED', 'x');
    });
    const b = p(async () => 'ok');
    expect((await new ProviderChain([a, b]).generate(req)).text).toBe('ok');
  });
  it('moves on HTTP errors', async () => {
    const b = p(async () => 'ok');
    expect(
      (
        await new ProviderChain([
          p(async () => {
            throw new LlmError('HTTP', '500');
          }),
          b,
        ]).generate(req)
      ).text,
    ).toBe('ok');
  });
  it('does not move on SCHEMA', async () => {
    const b = p(async () => 'ok');
    await expect(
      new ProviderChain([
        p(async () => {
          throw new LlmError('SCHEMA', 'x');
        }),
        b,
      ]).generate(req),
    ).rejects.toMatchObject({ code: 'SCHEMA' });
    expect(b.n).toBe(0);
  });
  it('throws the last error when all providers fail', async () => {
    await expect(
      new ProviderChain([
        p(async () => {
          throw new LlmError('RATE_LIMITED', 'x');
        }),
      ]).generate(req),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('providersFromEnv', () => {
  const base = { API_KEY: 'k'.repeat(32), MONGODB_URI: 'mongodb://test' };
  it('orders groq then openrouter and skips empty keys', () => {
    expect(
      providersFromEnv(
        loadEnv({
          ...base,
          GROQ_API_KEY: 'g'.repeat(30),
          OPENROUTER_API_KEY: 'o'.repeat(30),
        }),
      ).map((x) => x.name),
    ).toEqual(['groq', 'openrouter']);
    expect(
      providersFromEnv(
        loadEnv({ ...base, OPENROUTER_API_KEY: 'o'.repeat(30) }),
      ).map((x) => x.name),
    ).toEqual(['openrouter']);
  });
  it('throws when no key is set', () =>
    expect(() => providersFromEnv(loadEnv(base))).toThrow(/API key AI/));
  it('openrouter asks for providers that honour response_format', () =>
    expect(
      providersFromEnv(
        loadEnv({ ...base, OPENROUTER_API_KEY: 'o'.repeat(30) }),
      )[0].extraBody,
    ).toMatchObject({ provider: { require_parameters: true } }));
});

describe('ProviderChain cooldown', () => {
  it('skips a failing provider for 5 minutes, then tries it again', async () => {
    let now = 0;
    const a = p(async () => {
      throw new LlmError('HTTP', 'timeout');
    });
    const b = p(async () => 'ok');
    const chain = new ProviderChain([a, b], () => now);
    await chain.generate(req);
    await chain.generate(req);
    expect([a.n, b.n]).toEqual([1, 2]);
    now = 5 * 60_000;
    await chain.generate(req);
    expect(a.n).toBe(2);
  });

  it('still tries a resting provider when every provider is resting', async () => {
    const a = p(async () => {
      throw new LlmError('HTTP', 'down');
    });
    const chain = new ProviderChain([a], () => 0);
    await expect(chain.generate(req)).rejects.toThrow('down');
    await expect(chain.generate(req)).rejects.toThrow('down');
    expect(a.n).toBe(2);
  });
});

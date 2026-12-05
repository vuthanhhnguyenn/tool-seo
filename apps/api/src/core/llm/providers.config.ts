import type { Env } from '../config/env';
import type { ProviderConfig } from './llm.type';

/** Claude first, then Groq, then OpenRouter; a provider without key is skipped. */
export function providersFromEnv(env: Env): ProviderConfig[] {
  const all: ProviderConfig[] = [
    {
      name: 'claude',
      baseUrl: env.CLAUDE_BASE_URL,
      apiKey: env.CLAUDE_API,
      models: {
        write: env.CLAUDE_MODEL_WRITE,
        lite: env.CLAUDE_MODEL_LITE,
        cluster: env.CLAUDE_MODEL_CLUSTER,
        judge: env.CLAUDE_MODEL_JUDGE,
      },
      rpm: 30,
    },
    {
      name: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: env.GROQ_API_KEY,
      models: {
        write: env.GROQ_MODEL_WRITE,
        lite: env.GROQ_MODEL_LITE,
        cluster: env.GROQ_MODEL_WRITE,
        judge: env.GROQ_MODEL_LITE,
      },
      rpm: 25,
      tpm: 7000,
      rpd: 950,
      // gpt-oss reasons before answering; low effort leaves room for the JSON answer.
      extraBody: { reasoning_effort: 'low' },
    },
    {
      name: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: env.OPENROUTER_API_KEY,
      models: {
        write: env.OPENROUTER_MODEL_WRITE,
        lite: env.OPENROUTER_MODEL_LITE,
        cluster: env.OPENROUTER_MODEL_WRITE,
        judge: env.OPENROUTER_MODEL_LITE,
      },
      rpm: 18,
      rpd: 45,
      extraBody: {
        provider: { require_parameters: true },
        reasoning: { effort: 'low' },
      },
    },
  ];
  const usable = all.filter((p) => p.apiKey.trim());
  if (usable.length === 0)
    throw new Error(
      'Chưa có API key AI nào (CLAUDE_API, GROQ_API_KEY hoặc OPENROUTER_API_KEY)',
    );
  return usable;
}

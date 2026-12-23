import { randomUUID } from 'node:crypto';
import type { Env } from '../config/env';
import { normalizeBaseUrl } from './base-url';
import type { ProviderConfig } from './llm.type';

/** One id per process: OpenCode Go groups requests by it. */
const OPENCODE_SESSION = `seo-api-${randomUUID()}`;

/** Every built-in provider in the order tried, with or without a key. */
export function builtinProviders(env: Env): ProviderConfig[] {
  const groqIsReasoning =
    /gpt-oss/i.test(env.GROQ_MODEL_LITE) &&
    /gpt-oss/i.test(env.GROQ_MODEL_WRITE);
  return [
    {
      name: 'opencode',
      baseUrl: normalizeBaseUrl('openai', env.OPENCODE_BASE_URL),
      apiKey: env.OPENCODE_API_KEY,
      models: {
        write: env.OPENCODE_MODEL_TEXT,
        lite: env.OPENCODE_MODEL_TEXT,
        cluster: env.OPENCODE_MODEL_REASONING,
        plan: env.OPENCODE_MODEL_PLAN,
        judge: env.OPENCODE_MODEL_REASONING,
      },
      rpm: 30,
      thinkingHeadroom: 3000,
      ...(env.OPENCODE_9ROUTER_EFFORT && {
        extraBody: { reasoning_effort: env.OPENCODE_9ROUTER_EFFORT },
        schemaInSystem: true,
      }),
      // Left on, these models spend the whole output limit thinking and answer nothing.
      modelBody: {
        'deepseek-v4.1-flash': { thinking: { type: 'disabled' } },
        'qwen3.8-flash': { enable_thinking: false },
        'qwen3.8-max': { enable_thinking: false },
      },
      headers: { 'x-opencode-session': OPENCODE_SESSION },
    },
    {
      name: 'claude',
      kind: 'anthropic',
      baseUrl: normalizeBaseUrl('anthropic', env.CLAUDE_BASE_URL),
      apiKey: env.CLAUDE_API,
      models: {
        write: env.CLAUDE_MODEL_WRITE,
        lite: env.CLAUDE_MODEL_LITE,
        cluster: env.CLAUDE_MODEL_CLUSTER,
        plan: env.CLAUDE_MODEL_CLUSTER,
        judge: env.CLAUDE_MODEL_JUDGE,
      },
      rpm: 30,
    },
    {
      name: 'gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
      apiKey: env.GEMINI_API_KEY,
      models: {
        write: env.GEMINI_MODEL_WRITE,
        lite: env.GEMINI_MODEL_LITE,
        cluster: env.GEMINI_MODEL_WRITE,
        plan: env.GEMINI_MODEL_WRITE,
        judge: env.GEMINI_MODEL_LITE,
      },
      rpm: 15,
      rpd: 1400,
    },
    {
      name: 'groq',
      baseUrl: 'https://api.groq.com/openai/v1',
      apiKey: env.GROQ_API_KEY,
      models: {
        write: env.GROQ_MODEL_WRITE,
        lite: env.GROQ_MODEL_LITE,
        cluster: env.GROQ_MODEL_WRITE,
        plan: env.GROQ_MODEL_WRITE,
        judge: env.GROQ_MODEL_LITE,
      },
      rpm: 25,
      tpm: 11000,
      rpd: 950,
      ...(groqIsReasoning ? { extraBody: { reasoning_effort: 'low' } } : {}),
    },
    {
      name: 'openrouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      apiKey: env.OPENROUTER_API_KEY,
      models: {
        write: env.OPENROUTER_MODEL_WRITE,
        lite: env.OPENROUTER_MODEL_LITE,
        cluster: env.OPENROUTER_MODEL_WRITE,
        plan: env.OPENROUTER_MODEL_WRITE,
        judge: env.OPENROUTER_MODEL_LITE,
      },
      rpm: 18,
      rpd: 45,
      extraBody: {
        provider: { require_parameters: true },
        reasoning: { effort: 'none' },
      },
    },
  ];
}

/** OpenCode Go first, then Claude, Gemini, Groq, OpenRouter; a provider without key is skipped. */
export function providersFromEnv(env: Env): ProviderConfig[] {
  const usable = builtinProviders(env).filter((p) => p.apiKey.trim());
  if (usable.length === 0)
    throw new Error(
      'Chưa có API key AI nào (OPENCODE_API_KEY, GEMINI_API_KEY, GROQ_API_KEY hoặc OPENROUTER_API_KEY)',
    );
  return usable;
}

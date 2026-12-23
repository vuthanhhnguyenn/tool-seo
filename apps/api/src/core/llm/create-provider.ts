import type { Env } from '../config/env';
import { AnthropicProvider } from './anthropic.provider';
import type { LlmProvider, ProviderConfig } from './llm.type';
import { OpenAiCompatProvider } from './openai-compat.provider';
import { ProviderChain } from './provider-chain';
import { providersFromEnv } from './providers.config';

export const createProvider = (c: ProviderConfig): LlmProvider =>
  c.kind === 'anthropic'
    ? new AnthropicProvider(c)
    : new OpenAiCompatProvider(c);

export const createChain = (env: Env): LlmProvider =>
  new ProviderChain(providersFromEnv(env).map(createProvider));

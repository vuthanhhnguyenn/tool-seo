/** cluster and judge: a stronger model for grouping keywords and for scoring rules. */
export type ModelTier = 'write' | 'lite' | 'cluster' | 'judge';

export type LlmRequest = {
  tier: ModelTier;
  system: string;
  prompt: string;
  schemaName: string;
  jsonSchema: object;
  temperature: number;
  maxOutputTokens: number;
  /** For calls that write a long answer. */
  timeoutMs?: number;
};

export type LlmResponse = {
  text: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
};

export interface LlmProvider {
  generate(req: LlmRequest): Promise<LlmResponse>;
}

export type LlmErrorCode = 'RATE_LIMITED' | 'SCHEMA' | 'EMPTY' | 'HTTP';

export class LlmError extends Error {
  constructor(
    readonly code: LlmErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export type ProviderConfig = {
  name: 'claude' | 'gemini' | 'groq' | 'openrouter';
  baseUrl: string;
  apiKey: string;
  models: Record<ModelTier, string>;
  rpm: number;
  tpm?: number;
  rpd?: number;
  extraBody?: object;
};

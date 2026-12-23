/** cluster and judge: a stronger model for filtering keywords and for scoring rules; plan: the strongest, for grouping keywords into articles. */
export type ModelTier = 'write' | 'lite' | 'cluster' | 'judge' | 'plan';

export type LlmRequest = {
  /** Name of the tool step, used to pick the model chosen for it on the admin page. */
  task?: string;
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
  name: string;
  /** Defaults to openai. */
  kind?: 'openai' | 'anthropic';
  baseUrl: string;
  apiKey: string;
  models: Record<ModelTier, string>;
  rpm: number;
  tpm?: number;
  rpd?: number;
  extraBody?: object;
  /** Some gateways drop response_format when forwarding the request. */
  schemaInSystem?: boolean;
  /** Extra body fields for one model only, keyed by model name. */
  modelBody?: Record<string, object>;
  /** Added to the output limit for models whose thinking counts against it. */
  thinkingHeadroom?: number;
  /** Extra request headers, e.g. the session id OpenCode Go asks for. */
  headers?: Record<string, string>;
};

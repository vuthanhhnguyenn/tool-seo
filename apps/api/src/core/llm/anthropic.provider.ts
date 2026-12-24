import {
  LlmError,
  refusalHint,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type ProviderConfig,
} from './llm.type';
import { RateLimiter } from './rate-limiter';
import { readJson } from './read-json';

const MAX_429 = 3;
// A healthy answer takes a few seconds; waiting longer only delays the fallback.
const TIMEOUT_MS = 30_000;
// The judge reads a whole article against many rules at once.
const JUDGE_TIMEOUT_MS = 90_000;
const timeoutError = (name: string) =>
  new LlmError('HTTP', `${name}: hết thời gian xử lý`);

type MessagesResponse = {
  content?: { type: string; input?: unknown }[];
  stop_reason?: string;
  usage?: { input_tokens?: number; output_tokens?: number };
};

/** Anthropic-style /v1/messages. A forced tool call is what makes the JSON follow the schema. */
export class AnthropicProvider implements LlmProvider {
  private readonly limiter: RateLimiter;

  constructor(
    private readonly cfg: ProviderConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {
    this.limiter = new RateLimiter({ rpm: cfg.rpm }, Date.now, sleep);
  }

  private scrub(text: string): string {
    return text.split(this.cfg.apiKey).join('***').slice(0, 200);
  }

  private async post(body: string, timeout: number): Promise<Response> {
    try {
      return await this.fetchImpl(`${this.cfg.baseUrl}/v1/messages`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.cfg.apiKey}`,
          'anthropic-version': '2023-06-01',
        },
        body,
        signal: AbortSignal.timeout(timeout),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new LlmError('HTTP', `${this.cfg.name}: ${this.scrub(message)}`);
    }
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const deadlineAt =
      req.timeoutMs === undefined ? undefined : Date.now() + req.timeoutMs;
    const model = this.cfg.models[req.tier];
    const body = JSON.stringify({
      model,
      max_tokens: req.maxOutputTokens,
      temperature: req.temperature,
      system: req.system,
      messages: [{ role: 'user', content: req.prompt }],
      tools: [{ name: req.schemaName, input_schema: req.jsonSchema }],
      tool_choice: { type: 'tool', name: req.schemaName },
    });

    for (let attempt = 0; ; attempt++) {
      const remaining =
        deadlineAt === undefined ? undefined : deadlineAt - Date.now();
      if (remaining !== undefined && remaining <= 0)
        throw timeoutError(this.cfg.name);
      await this.limiter.acquire(0, deadlineAt);
      const requestRemaining =
        deadlineAt === undefined ? undefined : deadlineAt - Date.now();
      if (requestRemaining !== undefined && requestRemaining <= 0)
        throw timeoutError(this.cfg.name);
      const res = await this.post(
        body,
        requestRemaining ??
          (req.tier === 'judge' ? JUDGE_TIMEOUT_MS : TIMEOUT_MS),
      );

      if (res.status === 429) {
        if (attempt + 1 >= MAX_429)
          throw new LlmError(
            'RATE_LIMITED',
            `${this.cfg.name}: hết hạn mức (429)`,
          );
        const after = Number(res.headers.get('retry-after'));
        const delay =
          Number.isFinite(after) && after > 0
            ? after * 1000
            : 2 ** attempt * 1000;
        const remaining =
          deadlineAt === undefined ? undefined : deadlineAt - Date.now();
        if (remaining !== undefined && remaining <= 0)
          throw timeoutError(this.cfg.name);
        await this.sleep(
          remaining === undefined ? delay : Math.min(delay, remaining),
        );
        if (deadlineAt !== undefined && Date.now() >= deadlineAt)
          throw timeoutError(this.cfg.name);
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new LlmError(
          'HTTP',
          `${this.cfg.name}: ${refusalHint(res.status, text) ?? `HTTP ${res.status} ${this.scrub(text)}`}`.trim(),
        );
      }

      const data = await readJson<MessagesResponse>(res, this.cfg.name);
      if (data.stop_reason === 'max_tokens')
        throw new LlmError('SCHEMA', `${this.cfg.name}: đầu ra bị cắt cụt`);
      const input = data.content?.find((c) => c.type === 'tool_use')?.input;
      if (input === undefined)
        throw new LlmError(
          'EMPTY',
          `${this.cfg.name}: không có nội dung trả về`,
        );
      return {
        text: JSON.stringify(input),
        model: `${this.cfg.name}/${model}`,
        inputTokens: data.usage?.input_tokens,
        outputTokens: data.usage?.output_tokens,
      };
    }
  }
}

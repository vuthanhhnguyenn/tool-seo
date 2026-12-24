import {
  LlmError,
  refusalHint,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
  type ProviderConfig,
} from './llm.type';
import { parseDuration, RateLimiter } from './rate-limiter';
import { readJson } from './read-json';

const MAX_429 = 3;
const timeoutError = (name: string) =>
  new LlmError('HTTP', `${name}: hết thời gian xử lý`);

type ChatResponse = {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
};

/** One OpenAI-compatible chat endpoint (Groq, OpenRouter, ...). */
export class OpenAiCompatProvider implements LlmProvider {
  private readonly limiters = new Map<string, RateLimiter>();

  constructor(
    private readonly cfg: ProviderConfig,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  private limiter(model: string): RateLimiter {
    let l = this.limiters.get(model);
    if (!l) {
      l = new RateLimiter(
        { rpm: this.cfg.rpm, tpm: this.cfg.tpm, rpd: this.cfg.rpd },
        Date.now,
        this.sleep,
      );
      this.limiters.set(model, l);
    }
    return l;
  }

  /** Provider error code and a short message, with the key scrubbed. */
  private detail(body: string): string {
    let msg = body;
    try {
      const e = (
        JSON.parse(body) as { error?: { code?: unknown; message?: string } }
      ).error;
      msg = [e?.code, e?.message].filter(Boolean).join(': ');
    } catch {
      /* not JSON */
    }
    return msg.split(this.cfg.apiKey).join('***').slice(0, 200);
  }

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const deadlineAt =
      req.timeoutMs === undefined ? undefined : Date.now() + req.timeoutMs;
    const model = this.cfg.models[req.tier];
    const limiter = this.limiter(model);
    const system = this.cfg.schemaInSystem
      ? `${req.system}\n\nJSON Schema\n${JSON.stringify(req.jsonSchema)}`
      : req.system;
    const estimate =
      Math.ceil((system.length + req.prompt.length) / 3) + req.maxOutputTokens;
    const body = JSON.stringify({
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: req.prompt },
      ],
      temperature: req.temperature,
      max_completion_tokens:
        req.maxOutputTokens + (this.cfg.thinkingHeadroom ?? 0),
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: req.schemaName,
          strict: true,
          schema: req.jsonSchema,
        },
      },
      ...this.cfg.extraBody,
      ...this.cfg.modelBody?.[model],
    });

    for (let attempt = 0; ; attempt++) {
      const budgetRemaining =
        deadlineAt === undefined ? undefined : deadlineAt - Date.now();
      if (budgetRemaining !== undefined && budgetRemaining <= 0)
        throw timeoutError(this.cfg.name);
      await limiter.acquire(estimate, deadlineAt);
      const requestRemaining =
        deadlineAt === undefined ? undefined : deadlineAt - Date.now();
      if (requestRemaining !== undefined && requestRemaining <= 0)
        throw timeoutError(this.cfg.name);
      let res: Response;
      try {
        res = await this.fetchImpl(`${this.cfg.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.cfg.apiKey}`,
            ...this.cfg.headers,
          },
          body,
          ...(requestRemaining === undefined
            ? {}
            : { signal: AbortSignal.timeout(requestRemaining) }),
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new LlmError('HTTP', `${this.cfg.name}: ${this.detail(message)}`);
      }

      const remaining = Number(res.headers.get('x-ratelimit-remaining-tokens'));
      const reset = parseDuration(
        res.headers.get('x-ratelimit-reset-tokens') ?? '',
      );
      if (
        Number.isFinite(remaining) &&
        res.headers.has('x-ratelimit-remaining-tokens')
      )
        limiter.correct(remaining, reset);

      if (res.status === 429 || res.status === 502 || res.status === 503) {
        if (attempt + 1 >= MAX_429)
          throw new LlmError(
            res.status === 429 ? 'RATE_LIMITED' : 'HTTP',
            res.status === 429
              ? `${this.cfg.name}: hết hạn mức (429)`
              : `${this.cfg.name}: HTTP ${res.status}`,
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
        if (res.status === 400 && /schema|json_validate_failed/i.test(text))
          throw new LlmError(
            'SCHEMA',
            `${this.cfg.name}: đầu ra không khớp schema`,
          );
        throw new LlmError(
          'HTTP',
          `${this.cfg.name}: ${refusalHint(res.status, text) ?? `HTTP ${res.status} ${this.detail(text)}`}`.trim(),
        );
      }

      const data = await readJson<ChatResponse>(res, this.cfg.name);
      const text = data.choices?.[0]?.message?.content ?? '';
      if (!text.trim())
        throw new LlmError(
          'EMPTY',
          `${this.cfg.name}: không có nội dung trả về`,
        );
      return {
        text,
        model: `${this.cfg.name}/${model}`,
        inputTokens: data.usage?.prompt_tokens,
        outputTokens: data.usage?.completion_tokens,
      };
    }
  }
}

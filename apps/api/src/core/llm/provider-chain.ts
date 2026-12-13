import {
  LlmError,
  type LlmProvider,
  type LlmRequest,
  type LlmResponse,
} from './llm.type';

/** A provider that just failed is skipped this long, so each call does not wait on it again. */
const REST_MS = 5 * 60_000;

function timeoutError(): LlmError {
  return new LlmError('HTTP', 'AI: hết thời gian xử lý');
}

function withinBudget<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(timeoutError()), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Tries providers in order; moves on only when a provider is out of quota or failing. */
export class ProviderChain implements LlmProvider {
  private readonly restUntil = new Map<LlmProvider, number>();

  constructor(
    private readonly providers: LlmProvider[],
    private readonly now: () => number = Date.now,
  ) {}

  async generate(req: LlmRequest): Promise<LlmResponse> {
    const deadlineAt =
      req.timeoutMs === undefined ? undefined : this.now() + req.timeoutMs;
    const awake = this.providers.filter(
      (p) => (this.restUntil.get(p) ?? 0) <= this.now(),
    );
    // When every provider is resting, trying them is better than failing outright.
    const order = awake.length > 0 ? awake : this.providers;
    let last: unknown = new LlmError('HTTP', 'Không có nhà cung cấp AI nào');
    for (const p of order) {
      try {
        const remaining =
          deadlineAt === undefined ? undefined : deadlineAt - this.now();
        if (remaining !== undefined && remaining <= 0) throw timeoutError();
        const request =
          remaining === undefined ? req : { ...req, timeoutMs: remaining };
        const answer =
          remaining === undefined
            ? await p.generate(request)
            : await withinBudget(p.generate(request), remaining);
        if (deadlineAt !== undefined && this.now() >= deadlineAt)
          throw timeoutError();
        this.restUntil.delete(p);
        return answer;
      } catch (error) {
        if (deadlineAt !== undefined && this.now() >= deadlineAt)
          throw timeoutError();
        last = error;
        const movable =
          error instanceof LlmError &&
          (error.code === 'RATE_LIMITED' || error.code === 'HTTP');
        if (!movable) throw error;
        this.restUntil.set(p, this.now() + REST_MS);
      }
    }
    throw last;
  }
}

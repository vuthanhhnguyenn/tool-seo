import { LlmError } from './llm.type';

const WINDOW_MS = 60_000;
const DAY_MS = 86_400_000;

/** "7.66s", "2m59.56s", "120ms" -> milliseconds. Unknown format -> 0. */
export function parseDuration(s: string): number {
  const m = /^(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)s)?(?:(\d+)ms)?$/.exec(
    s.trim(),
  );
  if (!m || !m[0]) return 0;
  return Math.round(
    Number(m[1] ?? 0) * 60_000 + Number(m[2] ?? 0) * 1000 + Number(m[3] ?? 0),
  );
}

/** Sliding-window limiter on requests and tokens per minute, plus an optional daily request cap. */
export class RateLimiter {
  private events: { at: number; tokens: number }[] = [];
  private day: number[] = [];
  private override?: { remaining: number; until: number };

  constructor(
    private readonly opts: { rpm: number; tpm?: number; rpd?: number },
    private readonly now: () => number = Date.now,
    private readonly sleep: (ms: number) => Promise<void> = (ms) =>
      new Promise((r) => setTimeout(r, ms)),
  ) {}

  async acquire(tokens: number, deadlineAt?: number): Promise<void> {
    const { rpm, tpm, rpd } = this.opts;
    for (;;) {
      const t = this.now();
      if (deadlineAt !== undefined && t >= deadlineAt)
        throw new LlmError('HTTP', 'AI: hết thời gian chờ hạn mức');
      this.events = this.events.filter((e) => t - e.at < WINDOW_MS);
      this.day = this.day.filter((at) => t - at < DAY_MS);
      if (rpd !== undefined && this.day.length >= rpd)
        throw new LlmError('RATE_LIMITED', 'Hết lượt trong ngày');

      if (
        this.override &&
        t < this.override.until &&
        tokens > this.override.remaining
      ) {
        const wait = this.override.until - t;
        await this.sleep(
          deadlineAt === undefined ? wait : Math.min(wait, deadlineAt - t),
        );
        continue;
      }
      const used = this.events.reduce((s, e) => s + e.tokens, 0);
      const fitsTokens =
        tpm === undefined || used + tokens <= tpm || this.events.length === 0;
      if (this.events.length < rpm && fitsTokens) {
        if (deadlineAt !== undefined && this.now() >= deadlineAt)
          throw new LlmError('HTTP', 'AI: hết thời gian chờ hạn mức');
        this.events.push({ at: t, tokens });
        this.day.push(t);
        if (this.override && t < this.override.until)
          this.override.remaining -= tokens;
        return;
      }
      const wait = Math.max(1, WINDOW_MS - (t - this.events[0].at));
      await this.sleep(
        deadlineAt === undefined ? wait : Math.min(wait, deadlineAt - t),
      );
    }
  }

  /** Provider told us how many tokens remain until a reset; trust it over our estimate. */
  correct(remainingTokens: number, resetMs: number): void {
    this.override = { remaining: remainingTokens, until: this.now() + resetMs };
  }
}

// Google and DuckDuckGo use undocumented suggestion endpoints; Serper is a credit-based fallback.
// A failed source is reported, never invented.
import { z } from 'zod';

export type SuggestSource = 'google' | 'ddg';
/** null: that source did not answer. */
export type SuggestAnswer = Record<SuggestSource, string[] | null> & {
  /** Separate Serper provenance for callers that opt in; omitted from legacy shape. */
  serper?: string[] | null;
};
type Saved = { items: string[]; fetchedAt: string };
export type SuggestStore = {
  read(key: string): Promise<Saved | undefined>;
  write(key: string, value: Saved): Promise<void>;
};

const URLS: Record<SuggestSource, string> = {
  google:
    'https://suggestqueries.google.com/complete/search?client=firefox&hl=vi&gl=VN&ie=utf-8&oe=utf-8&q=',
  ddg: 'https://duckduckgo.com/ac/?type=list&kl=vn-vi&q=',
};
const SERPER_AUTOCOMPLETE = 'https://google.serper.dev/autocomplete';
const serperSuggestions = z.object({
  suggestions: z.array(z.object({ value: z.string() })).default([]),
});
const FRESH_MS = 7 * 86_400_000;
const TIMEOUT_MS = 5000;
const MAX_REQUEST_MS = 2500;
const ATTEMPTS = 2;
const MAX_IN_FLIGHT = 4;
const THROTTLED_IN_FLIGHT = 1;
const RATE_LIMIT_COOLDOWN_MS = 10_000;

export type SuggestQueryOptions = {
  deadlineAt?: number;
  serperBudget?: { remaining: number; cacheHits?: number; retries?: number };
  separateSerper?: boolean;
};

const tuple = z.tuple([z.string(), z.array(z.string())]).rest(z.unknown());
const phrases = z.array(z.object({ phrase: z.string() }));
const tidy = (s: string) =>
  s.normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim();

export function parseSuggestions(body: unknown): string[] {
  const asTuple = tuple.safeParse(body);
  const list = asTuple.success
    ? asTuple.data[1]
    : phrases.parse(body).map((x) => x.phrase);
  return list.map(tidy).filter(Boolean);
}

export class SuggestClient {
  private inFlight = 0;
  private cooldownUntil = 0;
  private readonly sourceCooldowns = new Map<string, number>();
  private readonly waiters: { wake: (acquired: boolean) => void }[] = [];

  constructor(
    private readonly store: SuggestStore | null = null,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
    private readonly serperKey = '',
  ) {}

  async query(
    q: string,
    options: SuggestQueryOptions = {},
  ): Promise<SuggestAnswer> {
    const query = tidy(q);
    const [google, ddg] = await Promise.all([
      this.one('google', query, options.deadlineAt, options.serperBudget),
      this.one('ddg', query, options.deadlineAt, options.serperBudget),
    ]);
    // Serper autocomplete costs a credit, so it only stands in when Google itself did not answer.
    const serper =
      google === null
        ? await this.viaSerper(query, options.deadlineAt, options.serperBudget)
        : null;
    return options.separateSerper
      ? { google, ddg, serper }
      : { google: google ?? serper, ddg };
  }

  private async viaSerper(
    query: string,
    deadlineAt?: number,
    budget?: SuggestQueryOptions['serperBudget'],
  ): Promise<string[] | null> {
    if (!this.serperKey.trim()) return null;
    const key = `suggest:serper:${query}`;
    const hit = await this.store?.read(key);
    if (hit && this.now() - Date.parse(hit.fetchedAt) < FRESH_MS) {
      if (budget) budget.cacheHits = (budget.cacheHits ?? 0) + 1;
      return hit.items;
    }
    if (this.isCoolingDown('serper') || !budget || budget.remaining <= 0)
      return null;
    const release = await this.acquire(deadlineAt);
    if (!release) return null;
    if (!budget || budget.remaining <= 0) {
      release();
      return null;
    }
    if (this.isCoolingDown('serper')) {
      release();
      return null;
    }
    if (budget) budget.remaining -= 1;
    try {
      const res = await this.fetchImpl(SERPER_AUTOCOMPLETE, {
        method: 'POST',
        headers: {
          'X-API-KEY': this.serperKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ q: query, gl: 'vn', hl: 'vi' }),
        signal: AbortSignal.timeout(this.requestTimeout(deadlineAt)),
      });
      if (res.status === 429) {
        this.onRateLimited('serper');
        return null;
      }
      if (!res.ok) return null;
      const body = serperSuggestions.parse(await res.json());
      const items = body.suggestions.map((x) => tidy(x.value)).filter(Boolean);
      await this.store?.write(key, {
        items,
        fetchedAt: new Date(this.now()).toISOString(),
      });
      return items;
    } catch {
      return null;
    } finally {
      release();
    }
  }

  private async one(
    source: SuggestSource,
    query: string,
    deadlineAt?: number,
    budget?: SuggestQueryOptions['serperBudget'],
  ): Promise<string[] | null> {
    const key = `suggest:${source}:${query}`;
    const hit = await this.store?.read(key);
    if (hit && this.now() - Date.parse(hit.fetchedAt) < FRESH_MS) {
      if (budget) budget.cacheHits = (budget.cacheHits ?? 0) + 1;
      return hit.items;
    }
    if (this.isCoolingDown(source)) return null;
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const release = await this.acquire(deadlineAt);
      if (!release) return null;
      if (this.isCoolingDown(source)) {
        release();
        return null;
      }
      try {
        if (attempt && budget) budget.retries = (budget.retries ?? 0) + 1;
        const res = await this.fetchImpl(
          URLS[source] + encodeURIComponent(query),
          {
            headers: { 'User-Agent': 'Mozilla/5.0' },
            signal: AbortSignal.timeout(this.requestTimeout(deadlineAt)),
          },
        );
        if (res.status === 429) {
          this.onRateLimited(source);
          return null;
        }
        if (!res.ok) continue;
        const items = parseSuggestions(await res.json());
        await this.store?.write(key, {
          items,
          fetchedAt: new Date(this.now()).toISOString(),
        });
        return items;
      } catch {
        // Tried once more, then reported as unavailable.
      } finally {
        release();
      }
    }
    return null;
  }

  private requestTimeout(deadlineAt?: number): number {
    if (deadlineAt === undefined) return TIMEOUT_MS;
    return Math.min(MAX_REQUEST_MS, Math.max(1, deadlineAt - this.now()));
  }

  private async acquire(deadlineAt?: number): Promise<(() => void) | null> {
    if (deadlineAt !== undefined && deadlineAt <= this.now()) return null;
    if (this.inFlight < this.capacity() && this.waiters.length === 0) {
      this.inFlight += 1;
      return this.makeRelease();
    }
    const acquired = await new Promise<boolean>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const waiter = {
        wake: (acquired: boolean) => {
          if (settled) return;
          settled = true;
          if (timer) clearTimeout(timer);
          resolve(acquired);
        },
      };
      this.waiters.push(waiter);
      if (deadlineAt !== undefined) {
        timer = setTimeout(
          () => {
            const index = this.waiters.indexOf(waiter);
            if (index >= 0) this.waiters.splice(index, 1);
            waiter.wake(false);
          },
          Math.max(0, deadlineAt - this.now()),
        );
      }
    });
    if (!acquired) return null;
    if (deadlineAt !== undefined && deadlineAt <= this.now()) {
      this.inFlight -= 1;
      this.drainWaiters();
      return null;
    }
    return this.makeRelease();
  }

  private capacity(): number {
    return this.now() < this.cooldownUntil
      ? THROTTLED_IN_FLIGHT
      : MAX_IN_FLIGHT;
  }

  private isCoolingDown(source: string): boolean {
    const until = this.sourceCooldowns.get(source) ?? 0;
    if (this.now() >= until) {
      this.sourceCooldowns.delete(source);
      return false;
    }
    return true;
  }

  private onRateLimited(source: string): void {
    const until = this.now() + RATE_LIMIT_COOLDOWN_MS;
    this.cooldownUntil = Math.max(this.cooldownUntil, until);
    this.sourceCooldowns.set(source, until);
  }

  private drainWaiters(): void {
    while (this.inFlight < this.capacity() && this.waiters.length > 0) {
      const next = this.waiters.shift();
      if (!next) continue;
      this.inFlight += 1;
      next.wake(true);
    }
  }

  private makeRelease(): () => void {
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.inFlight -= 1;
      this.drainWaiters();
    };
  }
}

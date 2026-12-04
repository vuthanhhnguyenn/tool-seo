import { parseDuration, RateLimiter } from './rate-limiter';

function clock() {
  let t = 0;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
    advance: (ms: number) => (t += ms),
  };
}

describe('RateLimiter', () => {
  it('lets requests through under the limit', async () => {
    const c = clock();
    const l = new RateLimiter({ rpm: 2, tpm: 10_000 }, c.now, c.sleep);
    await l.acquire(10);
    await l.acquire(10);
    expect(c.sleeps).toEqual([]);
  });
  it('waits once the request window is full', async () => {
    const c = clock();
    const l = new RateLimiter({ rpm: 2, tpm: 10_000 }, c.now, c.sleep);
    await l.acquire(1);
    await l.acquire(1);
    await l.acquire(1);
    expect(c.sleeps.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(60_000);
  });
  it('blocks on tokens before requests', async () => {
    const c = clock();
    const l = new RateLimiter({ rpm: 30, tpm: 7000 }, c.now, c.sleep);
    await l.acquire(4000);
    await l.acquire(4000);
    expect(c.sleeps.length).toBeGreaterThan(0);
  });
  it('correct() shrinks the budget until reset', async () => {
    const c = clock();
    const l = new RateLimiter({ rpm: 30, tpm: 7000 }, c.now, c.sleep);
    l.correct(100, 5000);
    await l.acquire(500);
    expect(c.sleeps.reduce((a, b) => a + b, 0)).toBeGreaterThanOrEqual(5000);
  });
  it('throws RATE_LIMITED once the daily cap is used', async () => {
    const c = clock();
    const l = new RateLimiter({ rpm: 30, rpd: 1 }, c.now, c.sleep);
    await l.acquire(1);
    await expect(l.acquire(1)).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });
});

describe('parseDuration', () => {
  it('parses Groq reset formats', () => {
    expect(parseDuration('7.66s')).toBe(7660);
    expect(parseDuration('2m59.56s')).toBe(179560);
    expect(parseDuration('120ms')).toBe(120);
    expect(parseDuration('garbage')).toBe(0);
  });
});

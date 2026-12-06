import { HealthService } from './health.service';

type FakeDb = { command: () => Promise<unknown> };

type FakeRedis = { ping: () => Promise<string> };

const okDb: FakeDb = { command: () => Promise.resolve({ ok: 1 }) };

const badDb: FakeDb = {
  command: () => Promise.reject(new Error('MONGO_ERROR: not connected')),
};

const svc = (db: FakeDb, redis: FakeRedis) =>
  new HealthService(db as never, redis as never);

describe('HealthService', () => {
  it('reports db and redis true when both respond', async () => {
    expect(
      await svc(okDb, { ping: () => Promise.resolve('PONG') }).check(),
    ).toEqual({
      status: 'ok',
      db: true,
      redis: true,
    });
  });

  it('reports redis false when ping rejects', async () => {
    const result = await svc(okDb, {
      ping: () => Promise.reject(new Error('ECONNREFUSED')),
    }).check();

    expect(result.redis).toBe(false);
  });

  it('reports redis false within ~1s when ping hangs', async () => {
    const startedAt = Date.now();
    const result = await svc(okDb, {
      ping: () => new Promise<string>(() => {}),
    }).check();

    expect(result.redis).toBe(false);
    expect(Date.now() - startedAt).toBeLessThan(1500);
  });

  it('reports db false when ping throws', async () => {
    expect(
      (await svc(badDb, { ping: () => Promise.resolve('PONG') }).check()).db,
    ).toBe(false);
  });
});

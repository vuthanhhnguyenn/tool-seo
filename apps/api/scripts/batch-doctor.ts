import { existsSync } from 'node:fs';
import Redis from 'ioredis';
import { readBatchPricing } from '../src/modules/writing-batches/batch-pricing';

type Health = { ready?: boolean; mode?: string; liveReady?: boolean; liveProvider?: string; liveModel?: string };

export async function inspectBatchSetup(env: NodeJS.ProcessEnv, checks: {
  redis: () => Promise<boolean>;
  writer: () => Promise<Health>;
}) {
  const [redis, writer] = await Promise.allSettled([checks.redis(), checks.writer()]);
  const redisReady = redis.status === 'fulfilled' && redis.value;
  const health = writer.status === 'fulfilled' ? writer.value : undefined;
  const price = readBatchPricing(env.WRITING_BATCH_PRICING_JSON);
  const mock = env.WRITING_BATCH_MOCK_ENABLED === 'true';
  const live = env.WRITING_BATCH_LIVE_ENABLED === 'true';
  const matches = !!price && !!health
    && health.liveProvider === price.provider && health.liveModel === price.model;
  const check = (enabled: boolean, name: string) => (enabled ? 'OK: ' : 'Thiếu: ') + name;
  return {
    liveReady: !!(redisReady && live && health?.liveReady && matches),
    lines: [
      check(redisReady, 'Redis'),
      check(!!health?.ready, 'Writer health'),
      check(mock, 'cờ mock ở API'),
      check(live, 'cờ live ở API'),
      check(health?.liveReady === true, 'Writer live'),
      check(!!price, 'bảng giá live'),
      matches ? 'OK: provider/model' : price && health?.liveReady ? 'Lệch provider/model' : 'Thiếu: provider/model đã xác nhận',
    ],
  };
}

async function main() {
  if (existsSync('.env')) process.loadEnvFile();
  const env = process.env;
  const result = await inspectBatchSetup(env, {
    redis: async () => {
      const client = new Redis(env.REDIS_URL || 'redis://localhost:6379', {
        lazyConnect: true, connectTimeout: 2500, commandTimeout: 2500, retryStrategy: () => null,
      });
      client.on('error', () => {});
      try {
        await client.connect();
        return await client.ping() === 'PONG';
      } finally {
        client.disconnect();
      }
    },
    writer: async () => {
      if (!env.API_KEY) throw new Error('Missing API key');
      const base = (env.WRITER_URL || 'http://127.0.0.1:4100').replace(/\/$/, '');
      const response = await fetch(base + '/internal/writing/jobs/health', {
        headers: { 'x-internal-key': env.API_KEY }, redirect: 'error', signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) throw new Error('Writer unavailable');
      return await response.json() as Health;
    },
  });
  for (const line of result.lines) console.log(line);
  if (!result.liveReady) process.exitCode = 1;
}

if (require.main === module) void main().catch(() => {
  console.error('Thiếu: không đọc được cấu hình hoặc kiểm tra được dịch vụ.');
  process.exitCode = 1;
});

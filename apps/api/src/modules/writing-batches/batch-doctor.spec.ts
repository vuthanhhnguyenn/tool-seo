import { inspectBatchSetup } from '../../../scripts/batch-doctor';

const pricing = JSON.stringify({
  provider: 'test', model: 'model', effectiveDate: '2020-01-01', currency: 'USD',
  inputTokenLimit: 10, outputTokenLimit: 20, maxBatchCost: 1,
  usdPerMillion: { input: 1, output: 2, cacheRead: 1, cacheWrite: 1 },
});
const env = { WRITING_BATCH_MOCK_ENABLED: 'true', WRITING_BATCH_LIVE_ENABLED: 'true', WRITING_BATCH_PRICING_JSON: pricing };
const health = { ready: true, mode: 'mock', liveReady: true, liveProvider: 'test', liveModel: 'model' };
const checks = { redis: async () => true, writer: async () => health };
it('reports absent live pricing', async () => {
  const result = await inspectBatchSetup({ ...env, WRITING_BATCH_PRICING_JSON: '' }, checks);
  expect(result.lines).toContain('Thiếu: bảng giá live');
  expect(result.liveReady).toBe(false);
});
it('reports mismatched provider or model', async () => {
  const result = await inspectBatchSetup(env, { ...checks, writer: async () => ({ ...health, liveModel: 'other' }) });
  expect(result.lines).toContain('Lệch provider/model');
});
it('reports ready when dependencies and pricing match', async () => {
  const result = await inspectBatchSetup(env, checks);
  expect(result.liveReady).toBe(true);
  expect(result.lines.every(line => line.startsWith('OK'))).toBe(true);
});

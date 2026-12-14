import { chargeBatchUsage, readBatchPricing } from './batch-pricing';

const price = {
  provider: 'hupuna-gateway', model: 'writer-model', currency: 'USD',
  effectiveDate: '2026-01-01', inputTokenLimit: 10_000, outputTokenLimit: 2_000,
  maxBatchCost: 1,
  usdPerMillion: { input: 2, output: 8, cacheRead: 0.2, cacheWrite: 2.5 },
};
const read = (data: unknown) => readBatchPricing(JSON.stringify(data), new Date('2026-12-14T00:00:00Z'));

describe('batch pricing', () => {
  it('requires a complete, active price and a confirmed limit', () => {
    expect(readBatchPricing('')).toBeNull();
    expect(read({ ...price, effectiveDate: '2026-12-15' })).toBeNull();
    expect(read({ ...price, effectiveDate: '2026-02-30' })).toBeNull();
    expect(read({ ...price, usdPerMillion: { ...price.usdPerMillion, cacheWrite: undefined } })).toBeNull();
    expect(read({ ...price, maxBatchCost: 0 })).toBeNull();
  });

  it('reserves the highest input rate and rounds usage upward in USD micros', () => {
    const active = read(price)!;
    expect(active.maxCallCost).toBe(0.041);
    expect(chargeBatchUsage(active, {
      model: price.model, inputTokens: 250, outputTokens: 200, cacheReadTokens: 100, cacheWriteTokens: 250,
    })).toBe(0.002745);
    expect(chargeBatchUsage(active, { model: price.model, inputTokens: 0, outputTokens: 0, cacheReadTokens: 1, cacheWriteTokens: 0 })).toBe(0.000001);
    expect(() => chargeBatchUsage(active, { model: 'other', inputTokens: 0, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 })).toThrow();
    expect(() => chargeBatchUsage(active, { model: price.model, inputTokens: undefined, outputTokens: 1 })).toThrow();
  });

  it('invalidates confirmation when a model or rate changes', () => {
    const original = read(price)!;
    const reordered = Object.fromEntries(Object.entries(price).reverse());
    expect(read(reordered)?.version).toBe(original.version);
    expect(read({ ...price, model: 'new-model' })?.version).not.toBe(original.version);
    expect(read({ ...price, usdPerMillion: { ...price.usdPerMillion, input: 3 } })?.version).not.toBe(original.version);
  });
});

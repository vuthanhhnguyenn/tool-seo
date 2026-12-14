import { createHash } from 'node:crypto';
import { z } from 'zod';

const MICROS = 1_000_000;
const usd = z.number().min(0).max(10_000).refine(
  (value) => Math.abs(value * MICROS - Math.round(value * MICROS)) < 0.00001,
);
const PricingSchema = z.strictObject({
  provider: z.string().trim().min(1).max(150),
  model: z.string().trim().min(1).max(150),
  currency: z.literal('USD'),
  effectiveDate: z.iso.date(),
  inputTokenLimit: z.number().int().min(1).max(2_000_000),
  outputTokenLimit: z.number().int().min(1).max(200_000),
  maxBatchCost: usd.refine((value) => value > 0),
  usdPerMillion: z.strictObject({ input: usd, output: usd, cacheRead: usd, cacheWrite: usd }),
});

const tokenCount = z.number().int().nonnegative();
const UsageSchema = z.object({
  model: z.string(), inputTokens: tokenCount, outputTokens: tokenCount,
  cacheReadTokens: tokenCount, cacheWriteTokens: tokenCount,
});

export type BatchPrice = z.infer<typeof PricingSchema> & { version: string; maxCallCost: number };

function roundedCost(items: Array<[tokens: number, rate: number]>): number {
  const denominator = BigInt(MICROS);
  const numerator = items.reduce((sum, [tokens, rate]) => sum + BigInt(tokens) * BigInt(Math.round(rate * MICROS)), 0n);
  const micros = Number((numerator + denominator - 1n) / denominator);
  if (!Number.isSafeInteger(micros)) throw new RangeError('Chi phí sử dụng vượt phạm vi ghi nhận.');
  return micros / MICROS;
}

export function readBatchPricing(raw: string | undefined, now = new Date()): BatchPrice | null {
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const parsed = PricingSchema.safeParse(json);
  if (!parsed.success || parsed.data.effectiveDate > now.toISOString().slice(0, 10)) return null;
  const price = parsed.data;
  const rates = price.usdPerMillion;
  const maxCallCost = roundedCost([
    [price.inputTokenLimit, Math.max(rates.input, rates.cacheRead, rates.cacheWrite)],
    [price.outputTokenLimit, rates.output],
  ]);
  return {
    ...price,
    version: createHash('sha256').update(JSON.stringify(price)).digest('hex'),
    maxCallCost,
  };
}

export function chargeBatchUsage(price: BatchPrice, raw: unknown): number {
  const usage = UsageSchema.parse(raw);
  if (usage.model !== price.model) throw new Error('Model trả phí không khớp bảng giá đã xác nhận.');
  const rates = price.usdPerMillion;
  return roundedCost([
    [usage.inputTokens, rates.input], [usage.outputTokens, rates.output],
    [usage.cacheReadTokens, rates.cacheRead], [usage.cacheWriteTokens, rates.cacheWrite],
  ]);
}

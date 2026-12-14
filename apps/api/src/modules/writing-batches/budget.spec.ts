import { BudgetService } from './budget.service';
import { testMongo } from '../../core/db/testing';

describe('BudgetService', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  it('defaults live costs off and blocks reservations when pricing is unknown', async () => {
    const disabled = new BudgetService(mongo.db, mongo.client);
    await disabled.configureBatch('disabled', 5, true, 'table-v1');
    expect(await disabled.liveEnabledForBatch('disabled')).toBe(false);
    expect(await disabled.reserve('disabled', 'call-disabled', 1)).toEqual({
      status: 'denied',
    });

    const enabledForAccountingTest = new BudgetService(mongo.db, mongo.client, {
      liveCostsEnabled: true,
    });
    await enabledForAccountingTest.configureBatch('unknown-price', 5, false);
    expect(
      await enabledForAccountingTest.liveEnabledForBatch('unknown-price'),
    ).toBe(false);
    expect(
      await enabledForAccountingTest.reserve(
        'unknown-price',
        'call-unknown',
        1,
      ),
    ).toEqual({ status: 'denied' });
  });

  it('atomically grants at most two concurrent calls across workers', async () => {
    const budget = new BudgetService(mongo.db, mongo.client, {
      liveCostsEnabled: true,
    });
    await budget.configureBatch('batch', 10, true, 'table-v1');

    const grants = await Promise.all(
      ['call-1', 'call-2', 'call-3'].map((callId) =>
        budget.reserve('batch', callId, 1),
      ),
    );

    expect(grants.filter((grant) => grant.status === 'reserved')).toHaveLength(
      2,
    );
    expect(grants).toContainEqual({ status: 'denied', reason: 'slots' });
    expect(
      await mongo.db
        .collection('writing_batch_call_reservations')
        .countDocuments({
          status: 'reserved',
        }),
    ).toBe(2);
    expect(
      await mongo.db
        .collection<{ _id: string; activeCallIds: string[] }>(
          'writing_batch_budget_state',
        )
        .findOne({ _id: 'global' }),
    ).toMatchObject({
      activeCallIds: expect.arrayContaining(
        ['call-1', 'call-2', 'call-3'].filter(
          (_, i) => grants[i].status === 'reserved',
        ),
      ),
    });
  });

  it('enforces the batch cap, idempotently settles, and releases only reserved cost', async () => {
    const budget = new BudgetService(mongo.db, mongo.client, {
      liveCostsEnabled: true,
    });
    await budget.configureBatch('batch', 1, true, 'table-v1');

    expect(await budget.reserve('batch', 'call-1', 0.7)).toEqual({
      status: 'reserved',
    });
    expect(await budget.reserve('batch', 'call-2', 0.4)).toEqual({
      status: 'denied',
      reason: 'budget',
    });
    expect(await budget.reserve('batch', 'call-1', 0.7)).toEqual({
      status: 'existing',
    });
    expect(await budget.reserve('batch', 'call-1', 0.6)).toEqual({
      status: 'denied',
    });

    expect(await budget.settle('call-1', 0.5)).toBe(true);
    expect(await budget.settle('call-1', 0.5)).toBe(true);
    expect(await budget.settle('call-1', 0.4)).toBe(false);
    expect(await budget.reserve('batch', 'call-2', 0.5)).toEqual({
      status: 'reserved',
    });
    expect(await budget.release('call-2')).toBe(true);
    expect(await budget.release('call-2')).toBe(true);
    expect(await budget.reserve('batch', 'call-3', 0.5)).toEqual({
      status: 'reserved',
    });

    const row = await mongo.db
      .collection<{
        _id: string;
        costCapMicros: number;
        reservedMicros: number;
        spentMicros: number;
      }>('writing_batch_budgets')
      .findOne({ _id: 'batch' });
    expect(row).toMatchObject({
      costCapMicros: 1_000_000,
      reservedMicros: 500_000,
      spentMicros: 500_000,
    });
  });

  it('records an overrun and stops further calls even if the total cap is not exhausted', async () => {
    const budget = new BudgetService(mongo.db, mongo.client, {
      liveCostsEnabled: true,
    });
    await budget.configureBatch('batch', 1, true, 'table-v1');

    expect(await budget.reserve('batch', 'call-1', 0.4)).toEqual({
      status: 'reserved',
    });
    expect(await budget.settle('call-1', 0.6)).toBe(true);
    expect(await budget.reserve('batch', 'call-2', 0.01)).toEqual({
      status: 'denied',
      reason: 'unavailable',
    });

    const row = await mongo.db
      .collection<{
        _id: string;
        costCapMicros: number;
        reservedMicros: number;
        spentMicros: number;
      }>('writing_batch_budgets')
      .findOne({ _id: 'batch' });
    expect(row).toMatchObject({
      costCapMicros: 1_000_000,
      reservedMicros: 0,
      spentMicros: 600_000,
    });
  });

  it('does not let a batch cap be changed after it is configured', async () => {
    const budget = new BudgetService(mongo.db, mongo.client, {
      liveCostsEnabled: true,
    });
    expect(await budget.configureBatch('batch', 2, true, 'table-v1')).toBe(
      true,
    );
    expect(await budget.configureBatch('batch', 2, true, 'table-v1')).toBe(
      true,
    );
    expect(await budget.configureBatch('batch', 3, true, 'table-v1')).toBe(
      false,
    );
    expect(await budget.configureBatch('batch', 2, true, 'table-v2')).toBe(
      false,
    );
    expect(await budget.configureBatch('batch', 2, false)).toBe(false);
  });

  it('stops new work while usage is uncertain and resumes after accounting once', async () => {
    const budget = new BudgetService(mongo.db, mongo.client, { liveCostsEnabled: true });
    await budget.configureBatch('batch', 1, true, 'table-v1');
    expect(await budget.reserve('batch', 'first', 0.4, { task: 'section', priceVersion: 'table-v2' }))
      .toEqual({ status: 'denied' });
    expect(await budget.reserve('batch', 'first', 0.4, { task: 'section', priceVersion: 'table-v1' }))
      .toEqual({ status: 'reserved' });
    expect(await budget.markUncertain('first')).toBe(true);
    expect(await budget.markUncertain('first')).toBe(true);
    expect(await budget.summary('batch')).toEqual({
      costCap: 1, reservedCost: 0.4, actualCost: 0, unresolvedCalls: 1, currency: 'USD',
    });
    expect(await budget.reserve('batch', 'second', 0.1)).toEqual({ status: 'denied', reason: 'unavailable' });
    expect(await budget.settle('first', 0.2, { inputTokens: 180, outputTokens: 30 })).toBe(true);
    expect(await budget.settle('first', 0.2)).toBe(true);
    expect(await budget.summary('batch')).toMatchObject({ reservedCost: 0, actualCost: 0.2, unresolvedCalls: 0 });
    expect(await budget.reserve('batch', 'second', 0.1)).toEqual({ status: 'reserved' });
  });
});

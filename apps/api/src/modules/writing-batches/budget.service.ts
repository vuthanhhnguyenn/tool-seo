import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Collection, Db, MongoClient } from 'mongodb';
import { MONGO, MONGO_CLIENT } from '../../core/db/mongo.module';

const BATCH_BUDGETS = 'writing_batch_budgets';
const CALL_RESERVATIONS = 'writing_batch_call_reservations';
const BUDGET_STATE = 'writing_batch_budget_state';
const GLOBAL_STATE_ID = 'global';
const MAX_ACTIVE_CALLS = 2;
const USD_MICROS = 1_000_000;

export const WRITING_BUDGET_OPTIONS = 'WRITING_BUDGET_OPTIONS';

export type WritingBudgetOptions = {
  /** Must be explicitly enabled by server configuration before any paid call. */
  liveCostsEnabled?: boolean;
};

export type ReservationResult = {
  status: 'reserved' | 'existing' | 'denied';
  reason?: 'slots' | 'budget' | 'unavailable';
};

type CallMetadata = { priceVersion?: string; [field: string]: unknown };

type BatchBudgetDoc = {
  _id: string;
  costCapMicros: number;
  reservedMicros: number;
  spentMicros: number;
  priceKnown: boolean;
  priceVersion: string | null;
  unresolvedCalls?: number;
  overrun?: boolean;
  createdAt: Date;
  updatedAt: Date;
};

type CallReservationDoc = {
  _id: string;
  batchId: string;
  reservedMicros: number;
  status: 'reserved' | 'settled' | 'released';
  actualMicros?: number;
  metadata?: CallMetadata;
  usage?: Record<string, unknown>;
  uncertain?: boolean;
  createdAt: Date;
  finishedAt?: Date;
};

type BudgetStateDoc = {
  _id: string;
  activeCallIds: string[];
};

class ReservationDenied extends Error {
  constructor(readonly reason: NonNullable<ReservationResult['reason']>) {
    super(reason);
  }
}

function toMicros(usd: number): number {
  if (!Number.isFinite(usd) || usd < 0) {
    throw new RangeError('USD amount must be a finite non-negative number');
  }
  const scaled = usd * USD_MICROS;
  const micros = Math.round(scaled);
  if (!Number.isSafeInteger(micros) || Math.abs(scaled - micros) > 1e-6) {
    throw new RangeError('USD amount supports at most six decimal places');
  }
  return micros;
}

function validId(value: string): boolean {
  return value.trim().length > 0;
}

function isDuplicateKey(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: number }).code === 11000
  );
}

@Injectable()
export class BudgetService {
  private readonly budgets: Collection<BatchBudgetDoc>;
  private readonly reservations: Collection<CallReservationDoc>;
  private readonly state: Collection<BudgetStateDoc>;
  private readonly liveCostsEnabled: boolean;

  constructor(
    @Inject(MONGO) private readonly db: Db,
    @Inject(MONGO_CLIENT) private readonly client: MongoClient,
    @Optional()
    @Inject(WRITING_BUDGET_OPTIONS)
    options?: WritingBudgetOptions,
  ) {
    this.budgets = db.collection(BATCH_BUDGETS);
    this.reservations = db.collection(CALL_RESERVATIONS);
    this.state = db.collection(BUDGET_STATE);
    this.liveCostsEnabled = options?.liveCostsEnabled === true;
  }

  /** Persist the confirmed USD cap and whether pricing is complete for this batch. */
  async configureBatch(
    batchId: string,
    costCapUsd: number,
    priceKnown: boolean,
    priceVersion: string | null = null,
  ): Promise<boolean> {
    if (!validId(batchId)) throw new TypeError('batchId is required');
    if (typeof priceKnown !== 'boolean') {
      throw new TypeError('priceKnown must be a boolean');
    }
    if (priceKnown && !validId(priceVersion ?? '')) {
      throw new TypeError('priceVersion is required when pricing is known');
    }
    if (!priceKnown && priceVersion !== null) {
      throw new TypeError('priceVersion must be null when pricing is unknown');
    }
    const costCapMicros = toMicros(costCapUsd);
    const now = new Date();

    try {
      await this.budgets.insertOne({
        _id: batchId,
        costCapMicros,
        reservedMicros: 0,
        spentMicros: 0,
        priceKnown,
        priceVersion,
        createdAt: now,
        updatedAt: now,
      });
      return true;
    } catch (error) {
      if (!isDuplicateKey(error)) throw error;
      const existing = await this.budgets.findOne({ _id: batchId });
      return (
        existing?.costCapMicros === costCapMicros &&
        existing.priceKnown === priceKnown &&
        existing.priceVersion === priceVersion
      );
    }
  }

  async liveEnabledForBatch(batchId: string): Promise<boolean> {
    if (!this.liveCostsEnabled) return false;
    const budget = await this.budgets.findOne({ _id: batchId });
    return budget?.priceKnown === true;
  }

  /**
   * Atomically reserves budget and a shared slot. Dispatch only when status is
   * `reserved`; `existing` is idempotent accounting and must never redispatch.
   */
  async reserve(
    batchId: string,
    callId: string,
    maxCostUsd: number,
    metadata?: CallMetadata,
  ): Promise<ReservationResult> {
    if (!validId(batchId) || !validId(callId)) {
      throw new TypeError('batchId and callId are required');
    }
    const reservedMicros = toMicros(maxCostUsd);
    if (!(await this.liveEnabledForBatch(batchId))) return { status: 'denied' };
    if (metadata?.priceVersion && !await this.budgets.findOne({ _id: batchId, priceVersion: metadata.priceVersion })) {
      return { status: 'denied' };
    }

    const existing = await this.reservations.findOne({ _id: callId });
    if (existing) {
      return {
        status: (await this.matchesActiveReservation(
          existing,
          batchId,
          reservedMicros,
        ))
          ? 'existing'
          : 'denied',
      };
    }

    await this.ensureGlobalState();
    const session = this.client.startSession();
    try {
      await session.withTransaction(
        async () => {
          const now = new Date();
          await this.reservations.insertOne(
            {
              _id: callId,
              batchId,
              reservedMicros,
              status: 'reserved',
              ...(metadata === undefined ? {} : { metadata }),
              createdAt: now,
            },
            { session },
          );

          const budgetUpdate = await this.budgets.updateOne(
            {
              _id: batchId,
              priceKnown: true,
              overrun: { $ne: true },
              $or: [{ unresolvedCalls: 0 }, { unresolvedCalls: { $exists: false } }],
              $expr: {
                $lte: [
                  {
                    $add: ['$reservedMicros', '$spentMicros', reservedMicros],
                  },
                  '$costCapMicros',
                ],
              },
            },
            {
              $inc: { reservedMicros },
              $set: { updatedAt: now },
            },
            { session },
          );
          if (budgetUpdate.matchedCount !== 1) {
            const budget = await this.budgets.findOne({ _id: batchId }, { session });
            throw new ReservationDenied(budget?.overrun || budget?.unresolvedCalls ? 'unavailable' : 'budget');
          }

          const slotUpdate = await this.state.updateOne(
            {
              _id: GLOBAL_STATE_ID,
              $expr: { $lt: [{ $size: '$activeCallIds' }, MAX_ACTIVE_CALLS] },
            },
            { $addToSet: { activeCallIds: callId } },
            { session },
          );
          if (slotUpdate.modifiedCount !== 1) throw new ReservationDenied('slots');
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        },
      );
      return { status: 'reserved' };
    } catch (error) {
      if (error instanceof ReservationDenied) return { status: 'denied', reason: error.reason };
      if (isDuplicateKey(error)) {
        const raced = await this.reservations.findOne({ _id: callId });
        return {
          status:
            raced &&
            (await this.matchesActiveReservation(
              raced,
              batchId,
              reservedMicros,
            ))
              ? 'existing'
              : 'denied',
        };
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  /** Records the provider charge and frees the reserved amount and call slot. */
  async settle(callId: string, actualCostUsd: number, usage?: Record<string, unknown>): Promise<boolean> {
    if (!validId(callId)) throw new TypeError('callId is required');
    const actualMicros = toMicros(actualCostUsd);
    return this.finishReservation(callId, 'settled', actualMicros, usage);
  }

  /** Use only when the provider call is known not to have been submitted. */
  async release(callId: string): Promise<boolean> {
    if (!validId(callId)) throw new TypeError('callId is required');
    return this.finishReservation(callId, 'released');
  }

  async summary(batchId: string) {
    const row = await this.budgets.findOne({ _id: batchId });
    return {
      costCap: (row?.costCapMicros ?? 0) / USD_MICROS,
      reservedCost: (row?.reservedMicros ?? 0) / USD_MICROS,
      actualCost: (row?.spentMicros ?? 0) / USD_MICROS,
      unresolvedCalls: row?.unresolvedCalls ?? 0,
      currency: 'USD' as const,
    };
  }

  /** Keep both the budget and slot reserved until usage is reconciled. */
  async markUncertain(callId: string): Promise<boolean> {
    if (!validId(callId)) throw new TypeError('callId is required');
    const session = this.client.startSession();
    try {
      return await session.withTransaction(async () => {
        const row = await this.reservations.findOne({ _id: callId, status: 'reserved' }, { session });
        if (!row) return false;
        if (row.uncertain) return true;
        await this.reservations.updateOne({ _id: callId }, { $set: { uncertain: true } }, { session });
        const result = await this.budgets.updateOne(
          { _id: row.batchId }, { $inc: { unresolvedCalls: 1 }, $set: { updatedAt: new Date() } }, { session },
        );
        if (result.matchedCount !== 1) throw new Error('Budget reservation ledger is inconsistent');
        return true;
      });
    } finally {
      await session.endSession();
    }
  }

  private async finishReservation(
    callId: string,
    outcome: 'settled' | 'released',
    actualMicros?: number,
    usage?: Record<string, unknown>,
  ): Promise<boolean> {
    const session = this.client.startSession();
    let result = false;
    try {
      await session.withTransaction(
        async () => {
          result = false;
          const reservation = await this.reservations.findOne(
            { _id: callId },
            { session },
          );
          if (!reservation) return;
          if (reservation.status === outcome) {
            result =
              outcome === 'released' ||
              reservation.actualMicros === actualMicros;
            return;
          }
          if (reservation.status !== 'reserved') return;

          const now = new Date();
          const reservationUpdate = await this.reservations.updateOne(
            { _id: callId, status: 'reserved' },
            {
              $set: {
                status: outcome,
                ...(actualMicros === undefined ? {} : { actualMicros }),
                ...(usage === undefined ? {} : { usage }),
                finishedAt: now,
              },
            },
            { session },
          );
          if (reservationUpdate.modifiedCount !== 1) return;

          const budgetUpdate = await this.budgets.updateOne(
            {
              _id: reservation.batchId,
              reservedMicros: { $gte: reservation.reservedMicros },
            },
            {
              $inc: {
                reservedMicros: -reservation.reservedMicros,
                ...(actualMicros === undefined
                  ? {}
                  : { spentMicros: actualMicros }),
                ...(reservation.uncertain ? { unresolvedCalls: -1 } : {}),
              },
              $set: {
                updatedAt: now,
                ...(actualMicros !== undefined && actualMicros > reservation.reservedMicros ? { overrun: true } : {}),
              },
            },
            { session },
          );
          if (budgetUpdate.modifiedCount !== 1) {
            throw new Error('Budget reservation ledger is inconsistent');
          }

          await this.state.updateOne(
            { _id: GLOBAL_STATE_ID },
            { $pull: { activeCallIds: callId } },
            { session },
          );
          result = true;
        },
        {
          readConcern: { level: 'snapshot' },
          writeConcern: { w: 'majority' },
          readPreference: 'primary',
        },
      );
      return result;
    } finally {
      await session.endSession();
    }
  }

  private async ensureGlobalState(): Promise<void> {
    try {
      await this.state.updateOne(
        { _id: GLOBAL_STATE_ID },
        { $setOnInsert: { activeCallIds: [] } },
        { upsert: true },
      );
    } catch (error) {
      // Concurrent first reservations may both try to create the singleton row.
      if (!isDuplicateKey(error)) throw error;
    }
  }

  private async matchesActiveReservation(
    reservation: CallReservationDoc,
    batchId: string,
    reservedMicros: number,
  ): Promise<boolean> {
    if (
      reservation.batchId !== batchId ||
      reservation.reservedMicros !== reservedMicros ||
      reservation.status !== 'reserved'
    ) {
      return false;
    }
    const state = await this.state.findOne({ _id: GLOBAL_STATE_ID });
    return state?.activeCallIds.includes(reservation._id) === true;
  }
}

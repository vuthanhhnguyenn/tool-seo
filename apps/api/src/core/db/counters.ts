import type { Db } from 'mongodb';

const COUNTERS = 'counters';

type CounterDoc = { _id: string; seq: number };

/** Next number for a collection that used to auto-increment. Safe under parallel calls. */
export async function nextId(db: Db, name: string): Promise<number> {
  const doc = await db
    .collection<CounterDoc>(COUNTERS)
    .findOneAndUpdate(
      { _id: name },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' },
    );

  if (!doc) throw new Error(`Counter ${name} was not created`);

  return doc.seq;
}

/** Used by the import script: the next id becomes value + 1. */
export async function setCounter(
  db: Db,
  name: string,
  value: number,
): Promise<void> {
  await db
    .collection<CounterDoc>(COUNTERS)
    .updateOne({ _id: name }, { $set: { seq: value } }, { upsert: true });
}

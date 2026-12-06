import { nextId, setCounter } from './counters';
import { ensureIndexes } from './indexes';
import { testMongo } from './testing';

describe('counters', () => {
  let mongo: Awaited<ReturnType<typeof testMongo>>;

  beforeEach(async () => {
    mongo = await testMongo();
  });

  afterEach(async () => {
    await mongo.close();
  });

  it('nextId starts at 1 and increments', async () => {
    const ids = [
      await nextId(mongo.db, 'k'),
      await nextId(mongo.db, 'k'),
      await nextId(mongo.db, 'k'),
    ];

    expect(ids).toEqual([1, 2, 3]);
  });

  it('nextId is unique under 50 parallel calls', async () => {
    const ids = await Promise.all(
      Array.from({ length: 50 }, () => nextId(mongo.db, 'k')),
    );

    expect(new Set(ids).size).toBe(50);
  });

  it('setCounter makes the next id value+1', async () => {
    await setCounter(mongo.db, 'k', 41);

    expect(await nextId(mongo.db, 'k')).toBe(42);
  });

  it('ensureIndexes creates a unique index', async () => {
    await ensureIndexes(mongo.db, [
      { collection: 'dupes', key: { k: 1 }, unique: true },
    ]);
    await mongo.db.collection('dupes').insertOne({ k: 1 });

    await expect(
      mongo.db.collection('dupes').insertOne({ k: 1 }),
    ).rejects.toMatchObject({ code: 11000 });
  });
});

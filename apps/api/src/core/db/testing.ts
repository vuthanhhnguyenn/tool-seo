// Test helper: an in-memory MongoDB, so tests never touch Atlas and need no Docker.
import { randomUUID } from 'node:crypto';
import { MongoClient, type Db } from 'mongodb';
import { MongoMemoryReplSet } from 'mongodb-memory-server';

let replSet: Promise<MongoMemoryReplSet> | undefined;

function startReplSet(): Promise<MongoMemoryReplSet> {
  replSet ??= MongoMemoryReplSet.create({ replSet: { count: 1 } });
  return replSet;
}

/** A replica set, so tests can use transactions. One per Jest worker, started on first use. */
export async function testMongo(): Promise<{
  db: Db;
  client: MongoClient;
  close(): Promise<void>;
}> {
  const rs = await startReplSet();
  const client = new MongoClient(rs.getUri());
  await client.connect();
  const db = client.db(`test_${randomUUID().replace(/-/g, '')}`);

  return {
    db,
    client,
    close: async () => {
      await db.dropDatabase();
      await client.close();
    },
  };
}

// Without this the mongod child keeps the Jest worker alive after the last test.
if (typeof afterAll === 'function')
  afterAll(async () => {
    const running = replSet;
    replSet = undefined;
    if (running) await (await running).stop();
  });

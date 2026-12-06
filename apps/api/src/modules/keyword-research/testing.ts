// Test helpers: a real in-memory database and a small fake catalog.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { Db } from 'mongodb';
import { runMigrations } from '../../core/db/migrate';
import type { Db as SqliteDb } from '../../core/db/db.module';
import * as schema from '../../core/db/schema';
import { testMongo } from '../../core/db/testing';
import { ResearchRepo } from './research.repo';

export function memoryDb(): SqliteDb {
  const db = drizzle(new Database(':memory:'), { schema });
  runMigrations(db);
  return db;
}

const opened: (() => Promise<void>)[] = [];

/** Every database a test opened is dropped while the in-memory server still runs. */
if (typeof afterEach === 'function')
  afterEach(async () => {
    for (const close of opened.splice(0)) await close();
  });

export async function memoryRepo(): Promise<{
  repo: ResearchRepo;
  db: Db;
  close(): Promise<void>;
}> {
  const mongo = await testMongo();
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    try {
      await mongo.close();
    } catch {
      // The in-memory server may already be stopped by the shared helper.
    }
  };
  opened.push(close);
  return { repo: new ResearchRepo(mongo.db), db: mongo.db, close };
}

export const fakeCatalog = () => ({
  products: () => [
    {
      id: 1,
      name: 'Hộp carton 20x15x10cm sóng B',
      url: 'u',
      groupIds: [315],
      attributes: [{ name: 'Màu sắc', values: ['Nâu'] }],
      description: 'd',
    },
  ],
  groups: () => [
    { id: 36, parentId: 0, name: 'Hộp carton', count: 1 },
    { id: 315, parentId: 36, name: 'Hộp carton nắp đối', count: 1 },
  ],
  company: () => ({
    brand: 'Hupuna',
    contact: '',
    deliveryAreas: [] as string[],
    competitors: [] as string[],
  }),
});

export type CatalogReader = ReturnType<typeof fakeCatalog>;

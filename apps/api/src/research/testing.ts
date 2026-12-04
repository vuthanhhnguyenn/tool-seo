// Test helpers: a real in-memory database and a small fake catalog.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { resolve } from 'node:path';
import type { Db } from '../db/db.module';
import * as schema from '../db/schema';
import { ResearchRepo } from './research.repo';

export function memoryDb(): Db {
  const db = drizzle(new Database(':memory:'), { schema });
  migrate(db, { migrationsFolder: resolve(__dirname, '../../drizzle') });
  return db;
}

export const memoryRepo = (db: Db = memoryDb()) => new ResearchRepo(db);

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

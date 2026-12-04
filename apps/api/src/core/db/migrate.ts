import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../drizzle');
const MODULES = ['keyword-research', 'competitor-research'];

/** Core migrations first, then each module with its own journal table, so two people never share one. */
export function runMigrations(
  db: BetterSQLite3Database<Record<string, unknown>>,
): void {
  migrate(db, { migrationsFolder: ROOT });
  for (const name of MODULES)
    migrate(db, {
      migrationsFolder: join(ROOT, name),
      migrationsTable: `__drizzle_migrations_${name.replace('-', '_')}`,
    });
}

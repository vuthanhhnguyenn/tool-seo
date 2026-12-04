import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Global, Module } from '@nestjs/common';
import Database from 'better-sqlite3';
import {
  drizzle,
  type BetterSQLite3Database,
} from 'drizzle-orm/better-sqlite3';
import { runMigrations } from './migrate';
import { ENV, type Env } from '../config/env';
import * as schema from './schema';

export const DB = 'DB';

export type Db = BetterSQLite3Database<typeof schema>;

const projectRoot = resolve(__dirname, '../../..');

@Global()
@Module({
  providers: [
    {
      provide: DB,
      inject: [ENV],
      useFactory: (env: Env): Db => {
        const databasePath = resolve(projectRoot, env.DATABASE_PATH);
        mkdirSync(dirname(databasePath), { recursive: true });

        const sqlite = new Database(databasePath);
        sqlite.pragma('journal_mode = WAL');

        const db = drizzle(sqlite, { schema });
        runMigrations(db);
        return db;
      },
    },
  ],
  exports: [DB],
})
export class DbModule {}

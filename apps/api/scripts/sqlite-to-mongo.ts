// CLI: import the SQLite database into MongoDB, then SQLite is retired.
// Usage: npm run db:import-sqlite -w @seo/api [-- data/app.db --force]
// Reads MONGODB_URI and MONGODB_DB from apps/api/.env. Never prints the URI.
import { existsSync } from 'node:fs';
import { MongoClient } from 'mongodb';
import { importSqlite } from './sqlite-to-mongo.lib';

if (existsSync('.env')) process.loadEnvFile();

const args = process.argv.slice(2);
const force = args.includes('--force');
const positional = args.filter((a) => a !== '--force');
const sqlitePath = positional[0] ?? 'data/app.db';

const uri = process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB;

if (!uri) {
  console.error('MONGODB_URI is required (set it in apps/api/.env)');
  process.exit(1);
}

async function main(): Promise<void> {
  const client = new MongoClient(uri as string);
  await client.connect();
  try {
    const db = client.db(dbName || 'seo');
    const report = await importSqlite(sqlitePath, db, { force });

    let mismatch = false;
    for (const entry of report) {
      const ok = entry.rows === entry.docs;
      mismatch ||= !ok;
      console.log(
        `${entry.table.padEnd(36)} rows=${entry.rows} docs=${entry.docs}${ok ? '' : '  MISMATCH'}`,
      );
    }
    if (report.length === 0) console.log('No importable tables found');
    console.log(`Tables imported: ${report.length}`);

    if (mismatch) {
      console.error('Row and document counts differ; investigate before cutover');
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

void main();

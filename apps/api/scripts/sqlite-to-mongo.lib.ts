// One-time SQLite to MongoDB import. It carries its own table map so it keeps
// working after the Drizzle schema files are deleted (Task 7 of the migration plan).
// Run with: npm run db:import-sqlite -w @seo/api [-- data/app.db --force]
import Database from 'better-sqlite3';
import type { Db, Document } from 'mongodb';import { setCounter } from '../src/core/db/counters';

export type TableSpec = {
  table: string;
  pk: 'id' | 'key';
  /** Columns stored as JSON strings in SQLite, as real values in MongoDB. */
  json: string[];
  /** Integer 0/1 columns stored as booleans in MongoDB. */
  bool: string[];
};

/** All 22 tables, taken from the schema files of the migration plan (2026-12-06). */
export const TABLES: TableSpec[] = [
  // core
  { table: 'demo_runs', pk: 'id', json: [], bool: [] },
  { table: 'ai_calls', pk: 'id', json: [], bool: ['ok'] },
  { table: 'products', pk: 'id', json: ['group_ids', 'attributes'], bool: [] },
  { table: 'product_groups', pk: 'id', json: [], bool: [] },
  { table: 'site_posts', pk: 'id', json: [], bool: [] },
  { table: 'settings', pk: 'key', json: ['value'], bool: [] },
  { table: 'serp_cache', pk: 'key', json: ['results'], bool: [] },
  // keyword research
  {
    table: 'research_runs',
    pk: 'id',
    json: ['seeds', 'notes'],
    bool: ['auto', 'new_product'],
  },
  {
    table: 'keywords',
    pk: 'id',
    json: ['status', 'group_id', 'cluster_id', 'seen_in'],
    bool: ['doubtful'],
  },
  {
    table: 'clusters',
    pk: 'id',
    json: ['name', 'head_keyword_id', 'intent', 'evidence'],
    bool: ['flagged'],
  },
  // competitor research
  {
    table: 'competitor_runs',
    pk: 'id',
    json: ['secondary_keywords', 'selected_urls', 'notes'],
    bool: [],
  },
  { table: 'competitor_domain_keywords', pk: 'id', json: [], bool: [] },
  { table: 'competitor_pages', pk: 'id', json: ['schema_types'], bool: [] },
  { table: 'competitor_page_sections', pk: 'id', json: [], bool: [] },
  {
    table: 'competitor_insights',
    pk: 'id',
    json: ['ai', 'edited'],
    bool: [],
  },
  { table: 'competitor_comparisons', pk: 'id', json: ['result'], bool: [] },
  {
    table: 'competitor_page_classifications',
    pk: 'id',
    json: ['kind', 'intent', 'signals'],
    bool: ['ambiguous'],
  },
  {
    table: 'competitor_keyword_candidates',
    pk: 'id',
    json: [
      'keyword',
      'variants',
      'evidence',
      'metrics',
      'intent',
      'content_type',
      'decision',
      'consensus',
    ],
    bool: [],
  },
  { table: 'competitor_review_rounds', pk: 'id', json: ['providers'], bool: [] },
  { table: 'competitor_review_calls', pk: 'id', json: [], bool: [] },
  {
    table: 'competitor_candidate_reviews',
    pk: 'id',
    json: ['evidence_ids'],
    bool: [],
  },
  {
    table: 'competitor_reference_outlines',
    pk: 'id',
    json: ['outline'],
    bool: [],
  },
];

const BULK_CHUNK = 10_000;

function toCamel(s: string): string {
  return s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
}

export async function importSqlite(
  sqlitePath: string,
  db: Db,
  opts: { force: boolean },
): Promise<{ table: string; rows: number; docs: number }[]> {
  const sqlite = new Database(sqlitePath, { readonly: true });
  try {
    const names = (
      sqlite
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'",
        )
        .all() as { name: string }[]
    ).map((r) => r.name);
    const exists = new Set(names);
    const specs = TABLES.filter(
      (t) => exists.has(t.table) && !t.table.startsWith('__drizzle_migrations'),
    );

    // Check every target first, so a refused run writes nothing.
    for (const spec of specs) {
      const count = await db.collection(spec.table).countDocuments({});
      if (count > 0 && !opts.force)
        throw new Error(
          `Target collection ${spec.table} is not empty; re-run with --force`,
        );
    }

    const report: { table: string; rows: number; docs: number }[] = [];
    for (const spec of specs) {
      const rows = sqlite.prepare(`SELECT * FROM "${spec.table}"`).all() as Record<
        string,
        unknown
      >[];

      const jsonSet = new Set(spec.json);
      const boolSet = new Set(spec.bool);
      const col = db.collection<{ _id: number | string }>(spec.table);
      const docs = rows.map((row) => {
        const doc: Document = {};
        for (const [column, raw] of Object.entries(row)) {
          if (column === spec.pk) {
            doc._id = raw;
            continue;
          }
          let value = raw;
          if (jsonSet.has(column)) {
            if (typeof value === 'string') value = JSON.parse(value);
          } else if (boolSet.has(column)) {
            value = value === null ? null : value !== 0;
          }
          doc[toCamel(column)] = value;
        }
        return doc;
      });

      for (let i = 0; i < docs.length; i += BULK_CHUNK) {
        const chunk = docs
          .slice(i, i + BULK_CHUNK)
          .map((replacement) => ({
            replaceOne: {
              filter: { _id: replacement._id },
              replacement,
              upsert: true,
            },
          }));
        if (chunk.length > 0) await col.bulkWrite(chunk, { ordered: true });
      }

      if (spec.pk === 'id') {
        const maxId = rows.reduce((max, row) => Math.max(max, Number(row.id)), 0);
        await setCounter(db, spec.table, maxId);
      }

      report.push({
        table: spec.table,
        rows: rows.length,
        docs: await col.countDocuments({}),
      });
    }
    return report;
  } finally {
    sqlite.close();
  }
}

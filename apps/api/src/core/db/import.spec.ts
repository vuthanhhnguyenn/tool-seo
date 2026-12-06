// Tests for the one-time SQLite to MongoDB import (scripts/sqlite-to-mongo.lib.ts).
// They build a small SQLite file in a temp dir and import it into an in-memory Mongo.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import type { Db } from 'mongodb';
import { importSqlite } from '../../../scripts/sqlite-to-mongo.lib';
import { testMongo } from './testing';

function buildSqlite(dir: string): string {
  const path = join(dir, 'test.db');
  const sqlite = new Database(path);
  sqlite.exec(`
    CREATE TABLE research_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      seeds TEXT NOT NULL,
      group_id INTEGER NOT NULL,
      status TEXT NOT NULL,
      budget INTEGER NOT NULL,
      auto INTEGER NOT NULL,
      new_product INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL,
      error TEXT,
      started_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      progress_label TEXT
    );
    CREATE TABLE keywords (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL,
      text TEXT NOT NULL,
      source TEXT NOT NULL,
      status TEXT NOT NULL,
      group_id TEXT NOT NULL,
      cluster_id TEXT NOT NULL,
      drop_reason TEXT,
      confidence REAL,
      reason TEXT,
      volume INTEGER,
      serp_state TEXT NOT NULL,
      seen_in TEXT NOT NULL DEFAULT '[]',
      doubtful INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  sqlite
    .prepare(
      `INSERT INTO research_runs
        (id, seeds, group_id, status, budget, auto, new_product, notes, error,
         started_by, created_at, progress, progress_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      1,
      '["hộp carton"]',
      3,
      'done',
      40,
      1,
      0,
      '[]',
      null,
      'lan',
      '2026-12-01T00:00:00Z',
      100,
      null,
    );
  sqlite
    .prepare(
      `INSERT INTO research_runs
        (id, seeds, group_id, status, budget, auto, new_product, notes, error,
         started_by, created_at, progress, progress_label)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      2,
      '["băng keo"]',
      3,
      'failed',
      20,
      0,
      1,
      '["hết hạn ngạch"]',
      'quota',
      'minh',
      '2026-12-02T00:00:00Z',
      50,
      'đang lấy SERP',
    );

  const addKeyword = sqlite.prepare(
    `INSERT INTO keywords
      (id, run_id, text, source, status, group_id, cluster_id, drop_reason,
       confidence, reason, volume, serp_state, seen_in, doubtful)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  addKeyword.run(
    1,
    1,
    'hộp carton giá rẻ',
    'seed',
    '{"ai":{"dropped":false},"edited":null}',
    'null',
    'null',
    null,
    0.9,
    null,
    1200,
    'fresh',
    '["google"]',
    1,
  );
  addKeyword.run(
    2,
    1,
    'băng keo trong',
    'autocomplete',
    '{"ai":{"dropped":true},"edited":{"dropped":false}}',
    '7',
    'null',
    'ít liên quan',
    null,
    'không có sản phẩm',
    null,
    'cached',
    '[]',
    0,
  );

  sqlite
    .prepare('INSERT INTO settings (key, value) VALUES (?, ?)')
    .run('company', '{"name":"Hupuna"}');

  sqlite.close();
  return path;
}

describe('importSqlite', () => {
  let dir: string;
  let sqlitePath: string;
  let db: Db;
  let close: () => Promise<void>;

  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'import-'));
    sqlitePath = buildSqlite(dir);
    const mongo = await testMongo();
    db = mongo.db;
    close = () => mongo.close();
  });

  afterAll(async () => {
    rmSync(dir, { recursive: true, force: true });
    await close();
  });

  it('imports every row with JSON parsed and booleans converted', async () => {
    const report = await importSqlite(sqlitePath, db, { force: true });

    const keywords = await db
      .collection('keywords')
      .find()
      .sort({ _id: 1 })
      .toArray();
    expect(keywords).toHaveLength(2);
    expect(keywords[0]).toMatchObject({
      _id: 1,
      runId: 1,
      text: 'hộp carton giá rẻ',
      status: { ai: { dropped: false }, edited: null },
      groupId: null,
      clusterId: null,
      seenIn: ['google'],
      doubtful: true,
    });
    expect(keywords[1]).toMatchObject({
      _id: 2,
      status: { ai: { dropped: true }, edited: { dropped: false } },
      groupId: 7,
      dropReason: 'ít liên quan',
      doubtful: false,
    });

    const runs = await db
      .collection('research_runs')
      .find()
      .sort({ _id: 1 })
      .toArray();
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({
      _id: 1,
      seeds: ['hộp carton'],
      auto: true,
      newProduct: false,
      notes: [],
      error: null,
      progress: 100,
    });
    expect(runs[1]).toMatchObject({
      _id: 2,
      auto: false,
      newProduct: true,
      notes: ['hết hạn ngạch'],
      progressLabel: 'đang lấy SERP',
    });

    const settings = await db.collection('settings').find().toArray();
    expect(settings).toHaveLength(1);
    expect(settings[0]).toMatchObject({
      _id: 'company',
      value: { name: 'Hupuna' },
    });

    for (const entry of report) expect(entry.rows).toBe(entry.docs);
  });

  it('re-run with force does not duplicate', async () => {
    const before = await Promise.all(
      ['keywords', 'research_runs', 'settings'].map((name) =>
        db.collection(name).countDocuments(),
      ),
    );
    const report = await importSqlite(sqlitePath, db, { force: true });
    const after = await Promise.all(
      ['keywords', 'research_runs', 'settings'].map((name) =>
        db.collection(name).countDocuments(),
      ),
    );
    expect(after).toEqual(before);
    for (const entry of report) expect(entry.docs).toBe(entry.rows);
  });

  it('refuses non-empty target without force', async () => {
    await expect(
      importSqlite(sqlitePath, db, { force: false }),
    ).rejects.toThrow(/Target collection .+ is not empty; re-run with --force/);
    // Nothing was overwritten.
    expect(await db.collection('keywords').countDocuments()).toBe(2);
  });

  it('sets counters to max id', async () => {
    const counters = await db.collection('counters').find().toArray();
    const seq = Object.fromEntries(counters.map((c) => [c._id, c.seq]));
    expect(seq['keywords']).toBe(2);
    expect(seq['research_runs']).toBe(2);
    expect(seq).not.toHaveProperty('settings');
  });
});

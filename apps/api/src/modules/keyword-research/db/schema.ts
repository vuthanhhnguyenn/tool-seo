// Tables of keyword research. Only this module's owner edits this file.
import type {
  Editable,
  Intent,
  KeywordSource,
  KeywordStatus,
  RunStatus,
  SerpState,
} from '@seo/shared';
import { integer, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const researchRuns = sqliteTable('research_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  seeds: text('seeds', { mode: 'json' }).$type<string[]>().notNull(),
  groupId: integer('group_id').notNull(),
  status: text('status').$type<RunStatus>().notNull(),
  budget: integer('budget').notNull(),
  auto: integer('auto', { mode: 'boolean' }).notNull(),
  newProduct: integer('new_product', { mode: 'boolean' })
    .notNull()
    .default(false),
  notes: text('notes', { mode: 'json' }).$type<string[]>().notNull(),
  error: text('error'),
  startedBy: text('started_by').notNull(),
  createdAt: text('created_at').notNull(),
  progress: integer('progress').notNull().default(0),
  progressLabel: text('progress_label'),
});

export const keywords = sqliteTable('keywords', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: integer('run_id').notNull(),
  text: text('text').notNull(),
  source: text('source').$type<KeywordSource>().notNull(),
  status: text('status', { mode: 'json' })
    .$type<Editable<KeywordStatus>>()
    .notNull(),
  groupId: text('group_id', { mode: 'json' })
    .$type<Editable<number | null>>()
    .notNull(),
  clusterId: text('cluster_id', { mode: 'json' })
    .$type<Editable<number | null>>()
    .notNull(),
  dropReason: text('drop_reason'),
  confidence: real('confidence'),
  reason: text('reason'),
  volume: integer('volume'),
  serpState: text('serp_state').$type<SerpState>().notNull(),
  seenIn: text('seen_in', { mode: 'json' })
    .$type<('google' | 'ddg')[]>()
    .notNull()
    .default([]),
  doubtful: integer('doubtful', { mode: 'boolean' }).notNull().default(false),
});

export const clusters = sqliteTable('clusters', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  runId: integer('run_id').notNull(),
  name: text('name', { mode: 'json' }).$type<Editable<string>>().notNull(),
  headKeywordId: text('head_keyword_id', { mode: 'json' })
    .$type<Editable<number>>()
    .notNull(),
  intent: text('intent', { mode: 'json' })
    .$type<Editable<Intent | null>>()
    .notNull(),
  reason: text('reason').notNull(),
  evidence: text('evidence', { mode: 'json' }).$type<string[]>().notNull(),
  ownPosition: integer('own_position'),
  flagged: integer('flagged', { mode: 'boolean' }).notNull(),
});

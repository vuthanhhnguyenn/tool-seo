import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const demoRuns = sqliteTable('demo_runs', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  jobId: text('job_id').notNull(),
  startedBy: text('started_by').notNull(),
  createdAt: text('created_at').notNull(),
});

/** ME-06: one row per AI call attempt, success or not. */
export const aiCalls = sqliteTable('ai_calls', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  task: text('task').notNull(),
  model: text('model').notNull(),
  promptVersion: text('prompt_version').notNull(),
  ruleSetVersion: text('rule_set_version'),
  input: text('input').notNull(),
  output: text('output'),
  ok: integer('ok').notNull(),
  error: text('error'),
  createdAt: text('created_at').notNull(),
});

export const products = sqliteTable('products', {
  id: integer('id').primaryKey(),
  name: text('name').notNull(),
  url: text('url').notNull(),
  groupIds: text('group_ids', { mode: 'json' }).$type<number[]>().notNull(),
  attributes: text('attributes', { mode: 'json' })
    .$type<{ name: string; values: string[] }[]>()
    .notNull(),
  description: text('description').notNull(),
  syncedAt: text('synced_at').notNull(),
});

export const productGroups = sqliteTable('product_groups', {
  id: integer('id').primaryKey(),
  parentId: integer('parent_id').notNull(),
  name: text('name').notNull(),
  count: integer('count').notNull(),
});

export const sitePosts = sqliteTable('site_posts', {
  id: integer('id').primaryKey(),
  type: text('type').$type<'post' | 'page'>().notNull(),
  title: text('title').notNull(),
  url: text('url').notNull(),
  syncedAt: text('synced_at').notNull(),
});

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>().notNull(),
});

/** Search results per keyword, kept 30 days so a keyword is paid for once. */
export const serpCache = sqliteTable('serp_cache', {
  key: text('key').primaryKey(),
  results: text('results', { mode: 'json' })
    .$type<
      { url: string; title: string; snippet: string; position: number }[]
    >()
    .notNull(),
  fetchedAt: text('fetched_at').notNull(),
});

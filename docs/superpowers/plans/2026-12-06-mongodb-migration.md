# MongoDB Atlas Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This plan is run with `/opencode-plan-split` then `/opencode-parallel-plan`.

**Goal:** Replace SQLite/Drizzle in `apps/api` with MongoDB (one shared Atlas cluster), keeping every HTTP contract and every existing row.

**Architecture:** One collection per former table, same snake_case name, `_id` = the old primary key, JSON columns stored as real subdocuments. A global `MongoModule` provides the driver `Db`. Numeric ids for formerly auto-increment tables come from a `counters` collection. During waves 1 to 3 the old `DbModule` stays alive so every task merges into a compiling tree. The last task removes it.

**Tech Stack:** NestJS 11, `mongodb` driver 6, `mongodb-memory-server` (tests, `MongoMemoryReplSet`), Jest, zod, better-sqlite3 (import script only).

**Spec:** `docs/superpowers/specs/2026-12-06-mongodb-migration-design.md`

## Global Constraints

- HTTP API, `@seo/shared` types and the web app stay unchanged. Ids stay numbers.
- Dates stay ISO strings.
- New dependencies: only `mongodb`, plus `mongodb-memory-server` as a devDependency.
- Tests never touch Atlas or need Docker. They run on `MongoMemoryReplSet` through `testMongo()`.
- Existing tests keep their assertions. Only setup code and `await` change.
- Repo and service method names and parameters stay the same. Only the return type becomes `Promise<…>`.
- Each module owns its own `db/collections.ts`. Do not edit another module's files.
- Never read or write `.env`, and never print `MONGODB_URI`.
- Commits use the repo's git identity and carry no AI attribution trailer.

## Review Focus

- Parallel `nextId('keywords')` calls must never return the same id. Task 1 test `nextId is unique under 50 parallel calls`.
- A transaction that throws midway leaves no partial documents. Task 5 test `saveRound rolls back on failure`.
- Re-running the import must not duplicate data, and a non-empty target without `--force` must stop. Task 6 tests.
- `Editable<T>` fields must come back as objects, not strings. Task 4 test `keyword status round-trips as an object`.
- A missing `MONGODB_URI` must fail at startup with a readable message. Task 1 env test.

---

### Task 1: Mongo foundation (scaffold)

**Files:**
- Modify: `apps/api/package.json` (add `mongodb` ^6, devDependency `mongodb-memory-server` ^10; jest `"testTimeout": 60000`)
- Modify: `apps/api/src/core/config/env.ts`, `env.spec.ts`, `apps/api/.env.example`
- Create: `apps/api/src/core/db/mongo.module.ts`, `counters.ts`, `indexes.ts`, `ids.ts`, `collections.ts`, `testing.ts`, `counters.spec.ts`
- Modify: `apps/api/src/app.module.ts` (import `MongoModule` next to `DbModule`)

**Interfaces:**
- Produces:
  - `MONGO = 'MONGO'` (token, value `Db` from `mongodb`) and `MONGO_CLIENT = 'MONGO_CLIENT'` (token, `MongoClient`). Both exported from `core/db/mongo.module.ts` by a `@Global()` `MongoModule`.
  - `nextId(db: Db, name: string): Promise<number>` in `counters.ts`. Uses collection `counters`, document `{ _id: name, seq }`, `findOneAndUpdate` with `$inc` and upsert, and returns `seq`.
  - `setCounter(db: Db, name: string, value: number): Promise<void>`, which the import script calls.
  - `type IndexSpec = { collection: string; key: Record<string, 1 | -1>; unique?: boolean }` and `ensureIndexes(db: Db, specs: IndexSpec[]): Promise<void>` in `indexes.ts`.
  - `fromDoc<T extends { _id: number }>(doc: T): Omit<T, '_id'> & { id: number }` and `toDoc<T extends { id: number }>(row: T): Omit<T, 'id'> & { _id: number }` in `ids.ts`.
  - `collections.ts`:
    - Constant `CORE = { demoRuns: 'demo_runs', aiCalls: 'ai_calls', products: 'products', productGroups: 'product_groups', sitePosts: 'site_posts', settings: 'settings', serpCache: 'serp_cache' } as const`.
    - Document types for the 7 core collections. Each has the same fields as today's `core/db/schema.ts` rows, with `_id` in place of `id` or `key`, and JSON columns typed as their real objects.
    - `CORE_INDEXES: IndexSpec[]`.
  - `testMongo(): Promise<{ db: Db; client: MongoClient; close(): Promise<void> }>` in `testing.ts`. One `MongoMemoryReplSet` per Jest worker, started lazily and shared across calls. Each call returns a fresh database with a random name, and `close()` drops it.
  - env: `MONGODB_URI: z.string().min(1, 'MONGODB_URI is required (MongoDB Atlas connection string)')` and `MONGODB_DB: z.string().default('seo')`. `DATABASE_PATH` stays until Task 7.

- [ ] **Step 1: Write failing tests** in `core/db/counters.spec.ts`:
  - `nextId starts at 1 and increments`: three calls give `[1, 2, 3]`.
  - `nextId is unique under 50 parallel calls`: `new Set(await Promise.all(50 × nextId(db,'k'))).size === 50`.
  - `setCounter makes the next id value+1`: `setCounter(db,'k',41)`, then `nextId` returns `42`.
  - `ensureIndexes creates a unique index`: after `ensureIndexes`, inserting a duplicate key rejects with code `11000`.

  In `env.spec.ts`, add `missing MONGODB_URI throws a readable error`: parsing without the variable throws a message that contains `MONGODB_URI is required`.
- [ ] **Step 2: Run** `npm test -w @seo/api -- core/db core/config`. Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** the files listed under Produces. `MongoModule` connects with `new MongoClient(env.MONGODB_URI)`, provides `client.db(env.MONGODB_DB)`, runs `ensureIndexes(db, CORE_INDEXES)` in its factory, and closes the client in `onApplicationShutdown`. Add `MONGODB_URI=` and `MONGODB_DB=seo` to `.env.example`. Existing specs that build `Env` objects need a `MONGODB_URI` value; add `'mongodb://test'` where needed.
- [ ] **Step 4: Run** `npm test -w @seo/api -- core/db core/config && npm run typecheck -w @seo/api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): add MongoDB module, counters and test helper`

### Task 2: Catalog on Mongo

**Files:** Modify `apps/api/src/core/catalog/catalog.service.ts` and its spec (create `catalog.service.spec.ts` if none exists).

**Interfaces:**
- Consumes: `MONGO`, `MONGO_CLIENT`, `CORE`, the core document types, and `testMongo()` from Task 1.
- Produces:
  - `CatalogService.groups()`, `products(groupId?)` and `company()` **stay synchronous**. They read an in-memory snapshot, loaded in `onModuleInit()` and reloaded at the end of `sync()`. This keeps every consumer unchanged.
  - `sync()` stays async.
  - `saveCompany(info)` becomes `Promise<CompanyInfo>`. Update its controller caller to `await` it.

- [ ] **Step 1: Write failing tests:**
  - `sync replaces products and groups in one transaction`: a fake WordPress fetcher feeds the data, then `products()` returns it.
  - `snapshot survives restart`: create a new service on the same db, call `onModuleInit`, and the same products come back.
  - `saveCompany persists`: the value is still there after a fresh `onModuleInit`.
- [ ] **Step 2: Run** `npm test -w @seo/api -- core/catalog`. Expected: FAIL.
- [ ] **Step 3: Implement.** The transaction uses `client.startSession()` with `session.withTransaction`. Company info lives in `settings` under `_id: 'company'`, matching today's key.
- [ ] **Step 4: Run** `npm test -w @seo/api -- core/catalog && npm run typecheck -w @seo/api`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(catalog): store catalog in MongoDB`

### Task 3: Search caches, AI-call log, health and demo on Mongo

**Files:**
- Modify: `apps/api/src/core/search/search.module.ts`, `serp.service.ts`, `suggest.client.ts`, `volume.ts` (and the volume store consumers inside `core/search` only), with their specs.
- Modify: `apps/api/src/core/llm/ai-call.service.ts` and its spec.
- Modify: `apps/api/src/core/health/health.service.ts`, `apps/api/src/core/jobs/demo.processor.ts`.

**Interfaces:**
- Consumes: Task 1 exports.
- Produces:
  - `SerpStore`, `SuggestStore` and `VolumeStore` become async: `read(key): Promise<… | undefined>` and `write(key, value): Promise<void>`.
  - `mongoSerpStore(db)`, `mongoSuggestStore(db)` and `mongoVolumeStore(db)` replace the `db*Store` functions. They keep the same keys (`volume:<kw>`, suggest keys, `cacheKey(q)`), and are injected with `MONGO`.
  - The public methods of `SerpService` and `SuggestClient` keep their signatures. If a volume-store consumer outside `core/search` has to change, that change belongs to Task 4. List it in your report.
  - `HealthService.check()` reports db status from `db.command({ ping: 1 })`.

- [ ] **Step 1: Write failing tests:**
  - `mongoSerpStore round-trips results array` (stored as an array, not a string).
  - `serp cache hit within 30 days skips the client` (keep the existing test, now on `testMongo`).
  - `ai call is logged with ok=true/false`.
- [ ] **Step 2: Run** `npm test -w @seo/api -- core/search core/llm core/health`. Expected: FAIL.
- [ ] **Step 3: Implement.** Writes use `updateOne({ _id }, { $set }, { upsert: true })`.
- [ ] **Step 4: Run** `npm test -w @seo/api -- core && npm run typecheck -w @seo/api`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(core): search caches, AI log and health on MongoDB`

### Task 4: Keyword research on Mongo

**Files:**
- Create: `apps/api/src/modules/keyword-research/db/collections.ts`.
- Modify: `research.repo.ts`, every service, processor and controller in `modules/keyword-research` that calls the repo, `testing.ts`, and all keyword specs.
- The module class calls `ensureIndexes(db, KEYWORD_INDEXES)` in `onModuleInit`.

**Interfaces:**
- Consumes:
  - Task 1 exports.
  - Task 3's async `VolumeStore` (any consumer of it inside this module is yours to update).
- Produces:
  - `KEYWORD = { runs: 'research_runs', keywords: 'keywords', clusters: 'clusters' } as const`.
  - `RunRow`, `KeywordRow` and `ClusterRow` exported from `collections.ts`, with exactly today's fields (`id: number` …).
  - Every `ResearchRepo` method keeps its name and parameters and returns `Promise<…>`. Example: `run(id): Promise<RunRow | undefined>`, `addKeywords(...): Promise<void>`, `addCluster(...): Promise<number>`.
  - Ids come from `nextId(db, 'research_runs' | 'keywords' | 'clusters')`.
  - `testing.ts`: `memoryRepo()` becomes `async memoryRepo(): Promise<{ repo: ResearchRepo; db: Db; close(): Promise<void> }>`. `fakeCatalog` keeps its exact shape, because competitor specs import it. Delete `memoryDb`.
  - `KEYWORD_INDEXES`: `keywords {runId:1}`, `clusters {runId:1}`.

- [ ] **Step 1: Write failing tests** in `research.repo.spec.ts`:
  - `keyword status round-trips as an object`: `typeof (await repo.keyword(id)).status === 'object'`.
  - `progress never goes down`: keep the existing behaviour.
  - `addKeywords assigns increasing numeric ids`.
- [ ] **Step 2: Run** `npm test -w @seo/api -- modules/keyword-research`. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep `filterNew`'s per-run serialization working with async repo calls: every repo call inside it is awaited.
- [ ] **Step 4: Run** `npm test -w @seo/api -- modules/keyword-research && npm run typecheck -w @seo/api`. Expected: PASS, with the same test count as before plus the new tests.
- [ ] **Step 5: Commit** `refactor(keyword-research): move to MongoDB`

### Task 5: Competitor research on Mongo

**Files:**
- Create: `apps/api/src/modules/competitor-research/db/collections.ts`.
- Modify: `competitor.repo.ts`, `comparison.service.ts`, `insight.service.ts`, `multi-ai-review.service.ts`, `reference-outline.service.ts`, their callers inside the module, and all competitor specs.
- The module class calls `ensureIndexes(db, COMPETITOR_INDEXES)` in `onModuleInit`.

**Interfaces:**
- Consumes:
  - Task 1 exports.
  - `fakeCatalog` from `modules/keyword-research/testing.ts`, shape unchanged.
- Produces:
  - `COMPETITOR` names for the 12 collections. They match today's table names (`competitor_runs`, `competitor_domain_keywords`, `competitor_pages`, `competitor_page_sections`, `competitor_insights`, `competitor_comparisons`, `competitor_page_classifications`, `competitor_keyword_candidates`, `competitor_review_rounds`, `competitor_review_calls`, `competitor_candidate_reviews`, `competitor_reference_outlines`).
  - Row types with today's fields.
  - Every repo method keeps its name and parameters and returns `Promise<…>`.
  - The 4 `db.transaction` blocks become `session.withTransaction`, using `MONGO_CLIENT`.
  - `COMPETITOR_INDEXES` derived from the repo's `where` clauses.

- [ ] **Step 1: Write failing tests** in `competitor.repo.spec.ts`. For the method that writes a review round with its calls and candidate reviews, add `saveRound rolls back on failure`: inject a failure after the first insert, and assert that none of the three collections gained documents. Do the same for each of the other 3 transactional methods.
- [ ] **Step 2: Run** `npm test -w @seo/api -- modules/competitor-research`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -w @seo/api -- modules/competitor-research && npm run typecheck -w @seo/api`. Expected: PASS, with the same test count as before plus the new ones.
- [ ] **Step 5: Commit** `refactor(competitor-research): move to MongoDB`

### Task 6: SQLite to Mongo import script

**Files:**
- Create: `apps/api/scripts/sqlite-to-mongo.ts`, `apps/api/scripts/sqlite-to-mongo.lib.ts`, `apps/api/src/core/db/import.spec.ts` (imports the lib).
- Modify: `apps/api/package.json` (script `"db:import-sqlite": "ts-node --transpile-only scripts/sqlite-to-mongo.ts"`; move `better-sqlite3` to devDependencies).

**Interfaces:**
- Consumes: `setCounter` from Task 1.
- Produces: `importSqlite(sqlitePath: string, db: Db, opts: { force: boolean }): Promise<{ table: string; rows: number; docs: number }[]>`.
  - It defines its own explicit table map: `{ table, pk: 'id' | 'key', json: string[], bool: string[] }` for all 22 tables, taken from today's schema files. It does **not** import Drizzle schema files, which Task 7 deletes.
  - It skips `__drizzle_migrations*` tables.
  - It writes with `bulkWrite` replaceOne upserts by `_id`.
  - For every table with an integer `id` pk, it calls `setCounter(db, table, maxId)`.
  - It throws `Target collection <name> is not empty; re-run with --force` when a target already has documents and `force` is false.
  - The CLI reads `MONGODB_URI` and `MONGODB_DB` from `apps/api/.env`, takes the SQLite path as argument 1 (default `data/app.db`), and accepts `--force`. It prints the table/rows/docs report and exits 1 if any row count differs.

- [ ] **Step 1: Write failing tests.** Each builds a small SQLite file in a temp dir with better-sqlite3 (a few rows in `keywords` with a JSON `status`, in `research_runs` with boolean `auto`, and in `settings`):
  - `imports every row with JSON parsed and booleans converted`.
  - `re-run with force does not duplicate`.
  - `refuses non-empty target without force`.
  - `sets counters to max id`.
- [ ] **Step 2: Run** `npm test -w @seo/api -- core/db/import`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test -w @seo/api -- core/db && npm run typecheck -w @seo/api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(db): one-time SQLite to MongoDB import script`

### Task 7: Remove SQLite/Drizzle, docs and ignore rules

**Files:**
- Delete:
  - `apps/api/src/core/db/db.module.ts`, `migrate.ts` and `schema.ts`
  - `apps/api/src/modules/*/db/schema.ts`
  - `apps/api/drizzle/`, `apps/api/drizzle*.config.ts`
- Modify:
  - `app.module.ts` (drop `DbModule`).
  - `env.ts` and `env.spec.ts` (drop `DATABASE_PATH`), `.env.example`.
  - `apps/api/package.json`: remove `drizzle-orm`, `drizzle-kit` and the `db:generate:*` scripts.
  - `apps/api/tsconfig.build.json`, if it references drizzle.
  - `.gitignore`: add `backups/`, keep `apps/api/data/` ignored.
  - `CLAUDE.md` (Stack line, per spec), `docs/setup.md` (Atlas setup and import steps from the spec), `docs/lam-viec-2-nguoi.md` (each module owns `db/collections.ts` instead of migrations).

**Interfaces:**
- Consumes: Tasks 1 to 6 merged.
- Produces: no reference to `drizzle` or `DB` from `db.module` remains in `apps/api/src` (`grep -rn "drizzle\|db.module" apps/api/src` returns nothing).

- [ ] **Step 1: Delete and edit** the files listed above.
- [ ] **Step 2: Run** `npm run typecheck -w @seo/api && npm run lint -w @seo/api && npm test -w @seo/api && npm run build -w @seo/api`. Expected: all pass.
- [ ] **Step 3: Commit** `chore(db): remove SQLite and Drizzle`

## Cutover (conductor only, after all tasks merge; never delegated)

These steps need the real `.env` and the gitignored data folder, which worktrees do not have.

1. Back up `apps/api/data/app.db*` to `backups/sqlite-2026-12-06/`, as a copy.
2. Run `npm run db:import-sqlite -w @seo/api -- data/app.db`. The report must show 22/22 tables with rows = docs.
3. Move `apps/api/data/serp-samples/` to `apps/api/test/fixtures/serp-samples/` and commit them.
4. Move the original `app.db*` files into the backup folder, so `apps/api/data/` holds nothing.
5. Start the API against Atlas and smoke-test `GET /health`, `GET /research/runs` and `GET /catalog/groups`. Each should return the old data.

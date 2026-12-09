# Keyword Research Without Paid Lookups Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a keyword research run goes seed → free suggestions → AI filter → AI clusters → done, with no Geekflare or DataForSEO call.

**Architecture:** the existing AI grouping (`GroupService`) becomes the final clustering step, called at the end of `FilterService.filter`, which now ends the run with `done`. The SERP step, SERP-overlap clustering, volume fetch and DataForSEO client are deleted. Old fields and statuses stay in the schemas so earlier runs still load.

**Tech Stack:** NestJS + Jest (`apps/api`), zod (`packages/shared`), Next.js + Vitest (`apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-08-keyword-research-free-design.md` (Vietnamese).

## Global Constraints

- No change to `modules/competitor-research`, `GeekflareClient`, `SerpService`, `core/search/url.ts`, `ClusterHandoffSchema`.
- Keep in `@seo/shared`: `serpState`, `doubtful`, `ownPosition`, `budget`, statuses `awaiting_budget`, `searching`, `clustering`, `QuoteSchema` may go only if nothing imports it.
- Keep `VolumeStore` and `mongoVolumeStore`: Keyword Tool volumes are cached through it.
- Keep `CLAUDE_MODEL_CLUSTER` (tier `cluster` is used by filter and grouping).
- UI text in Vietnamese with full diacritics. Commits: repo identity, no AI trailer.

## Review Focus

- A run with more than 300 kept keywords: the first 300 get clusters, a note says how many were left without one (Task 1).
- The AI grouping fails twice: the run still ends `done` with no clusters and a note, never stuck in `filtering` (Task 1).
- An old run stuck at `awaiting_budget` shows "Gom cụm bằng AI" and the rerun works (Tasks 1, 3).
- "Chạy lại phân cụm" with edited clusters still asks before overwriting (Task 1).
- An old run with `ownPosition` and `serpState: done` still opens without errors (Task 3).

---

### Task 1: API — grouping is the last step

**Files:**
- Modify: `apps/api/src/modules/keyword-research/{filter.service,group.service,research.processor,research.controller,research.module,research.service,collect.service}.ts`, `apps/api/src/core/search/search.module.ts`, `apps/api/.env.example`
- Delete: `serp-step.service.ts`, `cluster.service.ts`, `cluster.ts`, `cluster.spec.ts`, `volume.service.ts`, `volume.service.spec.ts`, `core/search/dataforseo.client.ts`, `dataforseo.client.spec.ts`, `budget.ts` (and its tests in `search.spec.ts`), rules only `cluster.service` used (`rules/cluster.rules.ts`, `rules/batch.rules.ts` if unused after)
- Test: `filter.spec.ts`, `group.spec.ts`, `research.processor.spec.ts`, `research.service.spec.ts`, `collect.spec.ts`

**Interfaces:**
- `ResearchJob = { runId: number; step: 'collect' | 'filter' | 'cluster' | 'locations' }`.
- `rerun` with `step: 'cluster'` runs `GroupService.group(runId)` then sets `done`; allowed from `awaiting_budget` too.
- `MAX_GROUPED = 300`.
- Routes removed: `GET runs/:id/quote`, `POST runs/:id/search`, `POST runs/:id/reopen`, `POST runs/:id/volume/fetch`.

- [ ] **Step 1: failing tests**
  - `filter.spec.ts`: after `filter(run)` the status is `done` (was `awaiting_budget`).
  - `group.spec.ts`: `groups at most 300 keywords and notes the rest` — 302 kept keywords, the AI fake receives 300 ids, a run note contains `2 từ chưa được gom`.
  - `group.spec.ts`: `a failed grouping leaves no clusters and a note` — note text no longer says "sẽ tra mọi từ"; it says `AI không gom cụm được`.
  - `research.processor.spec.ts`: step `cluster` calls the grouper and the run ends `done`.
  - `collect.spec.ts`: drop the Google Ads cases; no `ideaSource` argument.
- [ ] **Step 2: run** `npm test -w @seo/api -- keyword-research`: the new cases FAIL.
- [ ] **Step 3: implement.** In `filter()`: progress label `Đã gom cụm`, status `done`. Processor `cluster` step: `group` then `setStatus(done)`. Delete the files above and their providers and routes; remove `fromAds`, `IDEAS_SOURCE`, `VOLUME_SOURCE`, `DATAFORSEO_*` (env schema and `.env.example`).
- [ ] **Step 4: run** `npm run build:shared && npm test -w @seo/api && npx tsc --noEmit -p apps/api && npm run lint -w @seo/api`: PASS.
- [ ] **Step 5: commit** `feat(keyword-research): AI clusters end the run, no paid lookups`

### Task 2: shared — drop unused request schemas

**Files:** `packages/shared/src/keyword.schema.ts`, its test.

- [ ] **Step 1:** remove `SearchRequestSchema`, `QuoteSchema`, `VolumeFetchSchema` if `grep -rn` finds no user outside the web files Task 3 deletes. Keep every field of `RunSchema`, `KeywordSchema`, `ClusterSchema`.
- [ ] **Step 2: run** `npm run build:shared && npm test -w @seo/shared`: PASS.
- [ ] **Step 3:** commit together with Task 3 (the web stops importing them there).

### Task 3: web — no budget gate, no Google marks

**Files:**
- Delete: `apps/web/src/app/research/[id]/_components/budget-gate.tsx`
- Modify: `run-view.tsx`, `workspace.tsx`, `keyword-panel.tsx`, `_utils/{clusters,export-csv,workspace,view}.ts`, `research/_components/{labels.ts,runs.tsx}`; their tests.

- [ ] **Step 1: failing tests**
  - `clusters.test.ts`: clusters sort by total volume descending, unknown volume last; `ownPosition` ignored.
  - `export-csv.test.ts`: no "Hạng Hupuna" column.
- [ ] **Step 2: run** `npm test -w @seo/web -- research`: FAIL.
- [ ] **Step 3: implement.** Remove the budget gate, "Lấy lượt tìm", "Kiểm chứng thêm", the SERP warning line, the Google dot and "Hạng Hupuna". A run at `awaiting_budget` shows a button `Gom cụm bằng AI` that posts `rerun` with `step: 'cluster'` (same confirm flow as the existing rerun). Labels: `awaiting_budget` → `Chờ gom cụm`.
- [ ] **Step 4: run** `npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web && npm run build -w @seo/web`: PASS.
- [ ] **Step 5: commit** `feat(web): research runs end with AI clusters`

### Task 4: docs and a real run

- [ ] **Step 1:** `CLAUDE.md` per spec "Tài liệu" (steps 2, 4, 6, data source table, the Geekflare line). `docs/setup.md`: drop DataForSEO.
- [ ] **Step 2:** restart the API, start one run with seed `màng pe`; it reaches `done` with clusters and no request to Geekflare or DataForSEO in the API log.
- [ ] **Step 3: commit** `docs: keyword research without paid lookups in CLAUDE.md`

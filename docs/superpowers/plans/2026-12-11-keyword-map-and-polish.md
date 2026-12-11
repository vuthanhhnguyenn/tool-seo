# Keyword map (step 5) Implementation Plan

> **For agentic workers:** Executor is Codex CLI (`codex exec`, model `gpt-5.6-sol`, reasoning medium), one git worktree per task; the conductor reviews and merges. Steps use checkbox syntax.

**Goal:** Give every cluster exactly one target page (existing WordPress page, new page, or "later"), chosen by AI among code-picked candidates, always with a reason, editable by the user; warn before re-running a near-identical research run.

**Architecture:** `matchLinkTargets` pre-filters up to 5 candidates per cluster; one AI call (chunks of 20 clusters) picks among them or proposes `new`/`later`; output validated by zod and rules KM-01..04 via `runWithFixes`. Result stored on `ClusterRow.target` as `Editable<ClusterTarget>`. Web shows it in the cluster head.

**Tech Stack:** NestJS + MongoDB repo, zod in `packages/shared` (consumed from built `dist`), Next.js App Router, jest/vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-keyword-map-and-polish-design.md`

## Global Constraints

- No new npm dependencies. Do not change `ClusterHandoffSchema`.
- All AI calls go through `AiCallService` + `runWithFixes`; prompt in `apps/api/prompts/keyword-research/km-map.md`.
- Every AI decision stores a Vietnamese `reason`. Edits use `Editable<T>`, `effective()`, `editedBy`, `editedAt`.
- Max 5 candidates per cluster, max 20 clusters per AI call.
- Never write to WordPress. Secrets only in `.env`. Commit message in English, no AI attribution trailer.
- UI copy in Vietnamese; four states (loading/empty/error/success) for the target area.

## Review Focus

- Cluster with zero candidates: AI may only answer `new` or `later` (test in Task 2a).
- AI returns a URL not in the candidate list: KM-01 blocks and `runWithFixes` retries (Task 2a).
- Two clusters assigned the same URL: warning W, not blocking (Task 2a).
- Re-running the map when the user already edited targets: edited targets are kept unless the user confirmed overwrite; response reports how many would be lost (Task 2b).
- Same seeds + same product group within 30 days: `similarRunId` returned, run is still created only when the client sends `force: true` (Task 3).

---

### Task 1: Shared schema (wave 0)

**Files:** Modify `packages/shared/src/keyword.schema.ts`, `packages/shared/src/keyword.schema.test.ts` (create if absent: `keyword.schema.test.ts`).

**Interfaces — Produces:**
- `ClusterTargetSchema = z.discriminatedUnion('kind', [{kind:'existing', url: string.url, title: string, reason: string.min(1)}, {kind:'new', title: string.min(1), reason: string.min(1)}, {kind:'later', reason: string.min(1)}])` and type `ClusterTarget`.
- `ClusterSchema.target: editable(ClusterTargetSchema).nullable()` (null = not mapped yet).
- `MapRequestSchema = {overwriteEdited: boolean default false}`; `MapResultSchema = {mapped: number, skippedEdited: number, lostEdits: number}`.
- `PatchClusterTargetSchema = {target: ClusterTargetSchema | null}` (null reverts to AI).
- `CreateRunSchema.force: boolean default false`; `CreateRunResultSchema` union: `{runId: number}` | `{similarRunId: number, similarCreatedAt: string}`.

- [ ] Write failing tests: each kind parses; `existing` without url fails; empty reason fails; `ClusterSchema` accepts `target: null`.
- [ ] Implement schemas; export from `index.ts`.
- [ ] Run `npm test -w @seo/shared` (pass) and `npm run build -w @seo/shared`.
- [ ] Commit `feat(shared): cluster target schema for keyword map`.

**Verify:** `npm test -w @seo/shared && npm run build -w @seo/shared`

### Task 2a: Pure logic (API)

**Files:** Create `apps/api/src/modules/keyword-research/map-candidates.ts`, `map-candidates.spec.ts`, `rules/map.rules.ts`, `rules/map.rules.spec.ts`.

**Interfaces — Consumes:** `matchLinkTargets`, `LinkTarget` (`core/catalog/match-link-targets.ts`); `ClusterTarget` (Task 1).
**Produces:**
- `candidatesFor(cluster: {headText: string; memberTexts: string[]}, posts, products): LinkTarget[]` — calls `matchLinkTargets(posts, products, [headText, ...memberTexts], 5)`.
- `mapRules(input): Rule[]` registered as KM-01..04 (level B, blocking) and KM-05 (W): KM-01 `existing` url must be in that cluster's candidates; KM-02 `new` needs non-empty title; KM-03 every decision has a reason; KM-04 every cluster in the batch has a decision; KM-05 two clusters share one `existing` url (warning).

- [ ] Write failing specs: candidates capped at 5 and ordered by match; zero-candidate cluster returns `[]`; one spec per KM rule (flagged and clean case).
- [ ] Implement; follow the shape of `rules/cluster.rules.ts`.
- [ ] Run `npx jest map-candidates map.rules` in `apps/api`.
- [ ] Commit `feat(keyword-research): map candidates and KM rules`.

**Verify:** `cd apps/api && npx jest map-candidates map.rules && npx tsc --noEmit`

### Task 2b: Service, repo, controller, prompt (API)

**Files:** Create `map.service.ts`, `map.service.spec.ts`, `apps/api/prompts/keyword-research/km-map.md`; modify `db/collections.ts` (`ClusterRow.target: Editable<ClusterTarget> | null`, plus `editedBy`/`editedAt` inside the Editable per `editable.ts`), `research.repo.ts`, `research.controller.ts`, `research.module.ts`, `research.service.ts` (RunDetail includes `target`).

**Interfaces — Consumes:** Tasks 1, 2a. **Produces:**
- `MapService.run(runId: number, opts: {overwriteEdited: boolean}, user: string): Promise<MapResult>` — pattern of `group.service.ts` (zod answer schema, `runWithFixes`, `AiCallService.call`); chunks of 20 clusters; clusters whose target has `edited !== null` are skipped unless `overwriteEdited`.
- `POST research/runs/:id/map` body `MapRequestSchema` → `MapResult`; `PATCH research/clusters/:id/target` body `PatchClusterTargetSchema` (sets `edited` + `editedBy`/`editedAt`; `null` clears `edited`).
- `repo.setClusterTarget(id, patch)`.

- [ ] Failing specs (fake `AiCallService`): maps all clusters; zero-candidate cluster gets only `new`/`later`; run with edited targets and `overwriteEdited:false` reports `skippedEdited` and keeps them; with `true` reports `lostEdits`; PATCH sets/reverts.
- [ ] Implement prompt (Vietnamese, JSON only, reason mandatory, "không chắc thì `later`") and service.
- [ ] Run focused specs, then full `npx jest` and `npx tsc --noEmit`.
- [ ] Commit `feat(keyword-research): AI keyword map service and endpoints`.

**Verify:** `cd apps/api && npx jest map.service research && npx tsc --noEmit`

### Task 3: Similar-run check (API)

**Files:** Modify `research.repo.ts` (`findSimilarRun(seeds, groupId, sinceIso)`), `research.controller.ts` (`create`), `research.service.spec.ts` or new `similar-run.spec.ts`.

**Interfaces — Consumes:** `CreateRunSchema.force`, `CreateRunResultSchema` (Task 1). Seeds compared after lowercase + accent-stripped + sorted; only runs with status finished within 30 days.

- [ ] Failing tests: same seeds in different order/accents → similar found; different group → none; older than 30 days → none; `force: true` creates anyway.
- [ ] Implement; `create` returns `{similarRunId, similarCreatedAt}` without creating when found and `force` false.
- [ ] Commit `feat(keyword-research): warn on near-identical research runs`.

**Verify:** `cd apps/api && npx jest similar-run research && npx tsc --noEmit`

### Task 4: Target card in cluster head (web)

**Files:** Create `apps/web/src/app/research/[id]/_components/target-card.tsx`, `_utils/target.ts`, `_utils/target.test.ts`; modify `workspace.tsx` (cluster head, stat tile "Chưa ghép trang", button "Ghép trang bằng AI"), `stat-tiles.tsx`.

**Interfaces — Consumes:** `ClusterTarget`, `effective`, `isEdited` from `@seo/shared`; endpoints of Task 2b via the existing `/api/be` fetch helper used in `workspace.tsx`.
**Produces:** `targetLabel(t: ClusterTarget | null): {tag: string; tone: 'ok'|'new'|'later'|'none'}`, `countUnmapped(clusters): number` (pure, tested).

- [ ] Failing vitest for `targetLabel` and `countUnmapped`.
- [ ] Implement card: kind tag, title + URL link, reason, `Sửa` (select existing/new/later + reason), "đã sửa" label + revert; four states; "để sau" stays visible with its label; confirm dialog before re-running when edits exist, stating `lostEdits`; button states the number of AI calls (`ceil(clusters/20)`).
- [ ] Run `npx vitest run`, `npx tsc --noEmit`, `npx eslint src/app/research`.
- [ ] Commit `feat(web): cluster target card and map action`.

**Verify:** `cd apps/web && npx vitest run && npx tsc --noEmit && npx eslint src/app/research`

### Task 5: Similar-run dialog (web)

**Files:** Modify `apps/web/src/app/research/_components/runs.tsx`; create `_components/similar-run-dialog.tsx`.

**Interfaces — Consumes:** `CreateRunResultSchema` (Task 1).

- [ ] On submit, if response has `similarRunId`, show dialog "Đã có lượt tương tự ngày …. Mở lượt cũ hay chạy lại?" with "Mở lượt cũ" (navigate) and "Chạy lại" (resubmit with `force: true`). Never auto-skip.
- [ ] Run tsc + eslint on the folder.
- [ ] Commit `feat(web): ask before re-running a similar research run`.

**Verify:** `cd apps/web && npx tsc --noEmit && npx eslint src/app/research`

## Parallel run

Executor: Codex CLI (`codex exec`), model `gpt-5.6-sol`, reasoning medium (default in `~/.codex/config.toml`). One worktree per task: `git worktree add ../tool.wt/<task> -b main--<task> <WAVE_BASE>`, `npm ci --prefer-offline`, no `.env`.

| Wave | Task | Model | Fallback | Files it owns | Verify command |
|---|---|---|---|---|---|
| 0 | 1 shared schema | gpt-5.6-sol | conductor | packages/shared/src/keyword.schema.ts (+test, index) | npm test -w @seo/shared && npm run build -w @seo/shared |
| 1 | 2a pure logic | gpt-5.6-sol | conductor | map-candidates.*, rules/map.rules.* | cd apps/api && npx jest map-candidates map.rules && npx tsc --noEmit |
| 1 | 3 similar-run API | gpt-5.6-sol | conductor | research.repo.ts, research.controller.ts `create`, similar-run spec | cd apps/api && npx jest similar-run research && npx tsc --noEmit |
| 1 | 4 target card web | gpt-5.6-sol | conductor | target-card.tsx, _utils/target*, workspace.tsx, stat-tiles.tsx | cd apps/web && npx vitest run && npx tsc --noEmit && npx eslint src/app/research |
| 1 | 5 similar dialog web | gpt-5.6-sol | conductor | runs.tsx, similar-run-dialog.tsx | cd apps/web && npx tsc --noEmit && npx eslint src/app/research |
| 2 | 2b service+controller | gpt-5.6-sol | conductor | map.service*, km-map.md, collections.ts, research.module.ts, research.service.ts | cd apps/api && npx jest map.service research && npx tsc --noEmit |

Concurrency cap: 3 (wave 1 runs 2a, 3, 4 first; 5 after one finishes).
Integration check after each wave: `cd packages/shared && npm test && npm run build`; `cd apps/api && npx jest && npx tsc --noEmit`; `cd apps/web && npx vitest run && npx tsc --noEmit`; eslint on touched folders.

Decisions:
- Task 3 and 2b both touch `research.repo.ts`/`research.controller.ts`: 3 runs in wave 1 and owns only `create`/`findSimilarRun`; 2b (wave 2) merges after and owns the rest.
- Task 4 and 5 need Task 1 types only; web calls to Task 2b endpoints are verified by the conductor after wave 2.
- Conductor (not Codex) owns `run-view.tsx` and `/writing/[id]` polish, so no file overlaps.

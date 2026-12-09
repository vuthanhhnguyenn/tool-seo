# Keyword Filter and Clusters Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** most keywords get an AI decision, the user sees and follows the AI's lean in one click, and every non-dropped keyword sits in an article-sized cluster.

**Architecture:** the filter sends seed-matching products first and decides review by an explicit `unsure` flag; it stores the AI lean in `suggestion`. Grouping takes keep + review words, groups up to 150 at once, and places the rest (and anything the AI missed) into existing clusters through a new assign step, also offered as "Xếp N từ chưa có cụm".

**Tech Stack:** NestJS + Jest, zod, Next.js + Vitest.

**Spec:** `docs/superpowers/specs/2026-12-09-keyword-filter-and-clusters-design.md`

## Global Constraints

- Old runs still load: `suggestion` defaults to `null`.
- Assign never changes an existing cluster's name, head or intent, nor a keyword whose `clusterId` the user edited.
- UI text Vietnamese with diacritics. Commits: repo identity, no AI trailer.

## Review Focus

- Group "Tất cả sản phẩm" + seed "màng pe": the facts sent start with Màng PE products (Task 1).
- AI misses ids twice: run ends done, missed words assigned or left unclustered with a note (Task 2).
- Dropping a word removes it from its cluster view; keeping a review word needs no regroup (Task 2, 3).
- "Làm theo gợi ý AI" skips words with no suggestion (Task 3).

---

### Task 1: filter — products by seed, `unsure`, `suggestion`, sorted batches

**Files:** `packages/shared/src/keyword.schema.ts`, `apps/api/src/modules/keyword-research/{filter.service,research.repo,collect.service}.ts`, `rules/filter.rules.ts`, `prompts/keyword-research/kw-filter.md`; tests `filter.spec.ts`, shared test.

- [ ] Tests: `seedProducts(products, seeds)` puts names sharing a seed word first (accent-insensitive, whole word, ignoring giá/mua/loại…); status `review` only for `unsure`, dropped seed; `keep` at confidence 0.5 when not unsure; `suggestion` stored as keep/drop; batches sorted by `normKey`.
- [ ] Implement; `KeywordSchema.suggestion: z.enum(['keep','drop']).nullable().default(null)`; verdict gets `unsure: z.boolean().default(false)`.
- [ ] `npm test -w @seo/api -- keyword-research` and shared tests pass. Commit `feat(keyword-research): filter sees seed products and asks the user only when unsure`.

### Task 2: grouping — keep + review, 150 per call, assign step, missed ids

**Files:** `group.service.ts`, `rules/group.rules.ts`, `prompts/keyword-research/cl-group.md`, new `prompts/keyword-research/cl-assign.md`, `research.processor.ts`, `research.controller.ts`, `research.service.ts`; tests `group.spec.ts`, `research.processor.spec.ts`.

- [ ] Tests: groups keep + review words; 160 words → one group call with 150 + one assign call with 10; missed ids after the fix go to assign, still missed → no cluster + note `từ chưa xếp được`; `assign(runId)` places unclustered words into existing or new clusters and leaves edited clusters untouched; job step `assign` ends `done`.
- [ ] Implement; `POST research/runs/:id/assign` enqueues step `assign` (status `clustering`).
- [ ] API tests, tsc, lint pass. Commit `feat(keyword-research): article-sized clusters for every kept word`.

### Task 3: web — AI lean, follow AI, place unclustered, seed form text

**Files:** `apps/web/src/app/research/[id]/_components/{workspace,run-view}.tsx`, `_utils/workspace.ts`, `_utils/clusters.ts`, `research/_components/runs.tsx` or the create form; tests.

- [ ] Tests: `lean(k)` = suggestion, else from dropReason when confidence is set, else null; `followAi(keywords)` builds edits only for review words with a lean; clusters sort by volume then size.
- [ ] Implement: badge "AI: nên giữ/nên loại", button "Làm theo gợi ý AI (N)", button "Xếp N từ chưa có cụm", "Cần xem" badge inside clusters, drop Google Ads text.
- [ ] Web tests, tsc, lint, build pass. Commit `feat(web): follow the AI on review words, place unclustered words`.

### Task 4: real run

- [ ] Rebuild, run seed "màng pe" (job runner, Redis down): review under 25%, all non-dropped words clustered, single-word clusters at most a third. Report numbers.

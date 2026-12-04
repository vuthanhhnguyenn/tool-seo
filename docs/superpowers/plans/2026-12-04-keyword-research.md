# Keyword Research (Stage A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From 1 to 5 seed keywords and a product group, produce reviewed keyword clusters with head keyword, intent, reason and hupuna.com position, usable from the web UI.

**Architecture:** Pure logic (text, URL, overlap, clustering, budget, rules) lives in small framework-free files with tests. Nest services wrap it with SQLite and two BullMQ queues (`catalog`, `research`). Next.js pages call the API through the existing `/api/be` proxy.

**Tech Stack:** Nest 11, Drizzle + better-sqlite3, BullMQ, zod 4, existing `AiCallService` / `runRules` / `runWithFixes`, Next 16, Jest (api), Vitest (shared, web).

**Spec:** `docs/superpowers/specs/2026-12-04-keyword-research-design.md`; rules text in `docs/superpowers/specs/2026-12-03-ai-rules-design.md` §6, §7, §8 bước 2-4.

## Global Constraints

- No new npm dependency.
- Search only through `POST https://api.geekflare.com/search`, header `x-api-key`, env `GEEKFLARE_API_KEY`; never scrape Google.
- 2 credits per lookup, at most 1 request per second, default cap 20 lookups per run, SERP cache valid 30 days.
- No lookup is spent before the user approves it, also in run-through mode; the `serp: true` try for seeds is part of the approved count.
- Tests never call a real external API; they use fakes and saved samples.
- Confidence threshold 0.7. AI temperature at most 0.3 for decisions, 0.7 for variant generation.
- Every AI call goes through `AiCallService`; prompts live in `apps/api/prompts/`.
- Never invent product attributes or search volume. Prices are not read from the website.
- AI results are editable: keep AI value and user value with `Editable<T>` and `effective()` from `@seo/shared`.
- UI text in Vietnamese; secrets only in `.env`, add names to `.env.example`.
- Trial group: WooCommerce category "Hộp carton" (id 36) including all descendants.
- Commit after each task. Do not push. Run the tests of the task; run the full suite once in the last task.

## Review Focus

- The same keyword typed in NFC, NFD, without accents or with double spaces must become one keyword (Task 3).
- A search that fails, returns fewer than 10 results or has results without URL must queue that keyword, not cluster it on partial data and not stop the run (Task 5).
- Credits running out in the middle of a run must stop lookups and keep everything already fetched (Task 5).
- WooCommerce names with HTML entities (`&#8211;`) and descriptions with tags must be stored as plain text; a missing attribute stays empty (Task 1).
- AI answers that drop, duplicate or invent a keyword id must be rejected and retried, never silently lose a keyword (Task 4).

---

### Task 1: Website catalog and company settings

**Files:**
- Create: `apps/api/src/catalog/{html.ts,woo.ts,catalog.service.ts,catalog.processor.ts,catalog.controller.ts,catalog.module.ts}`
- Modify: `apps/api/src/db/schema.ts`, `apps/api/src/jobs/queues.ts` (add `catalog`, `research`), `apps/api/src/jobs/jobs.module.ts`, `apps/api/src/app.module.ts`, `apps/api/src/config/env.ts` (`SITE_URL` default `https://hupuna.com`, `GEEKFLARE_API_KEY` default `''`), `apps/api/.env.example`, `apps/api/src/config/env.spec.ts`
- Create: `packages/shared/src/research.schema.ts` (export from `index.ts`)
- Test: `apps/api/src/catalog/woo.spec.ts`

**Interfaces:**
- Produces: `toPlainText(html: string): string`; `parseProduct(raw: unknown): CatalogProduct` with `CatalogProduct = {id:number; name:string; url:string; groupIds:number[]; attributes:{name:string; values:string[]}[]; description:string}`; `parseGroup(raw): {id:number; parentId:number; name:string; count:number}`; `fetchAll<T>(baseUrl:string, path:string, parse:(raw:unknown)=>T, fetchImpl?:typeof fetch): Promise<T[]>` (per_page=100, follow `x-wp-totalpages`); `descendants(groups, id:number): number[]` (includes id).
- Produces tables `products`, `product_groups`, `site_posts`, `settings(key,value json)`; `CompanyInfo = {brand:string; contact:string; deliveryAreas:string[]; competitors:string[]}` (brand default `Hupuna`).
- Endpoints: `POST /catalog/sync` -> `{jobId}`; `GET /catalog/groups`; `GET /catalog/products?groupId=`; `GET|PUT /settings/company`.

- [ ] **Step 1: Write failing tests** in `woo.spec.ts`:

```ts
expect(toPlainText('<p>Khổ&nbsp;40cm &#8211; dai</p><script>x()</script>')).toBe('Khổ 40cm – dai');
expect(parseProduct({ id: 1, name: 'Hộp &#8211; A', permalink: 'u', categories: [{ id: 36 }], attributes: [], description: '' }))
  .toEqual({ id: 1, name: 'Hộp – A', url: 'u', groupIds: [36], attributes: [], description: '' });
expect(descendants([{ id: 36, parentId: 0 }, { id: 314, parentId: 36 }, { id: 70, parentId: 314 }, { id: 9, parentId: 0 }] as never, 36).sort((a, b) => a - b)).toEqual([36, 70, 314]);
// fetchAll with a fake fetch answering 2 pages returns items of both pages and requests page=2
// fetchAll rejects on HTTP 500
```

- [ ] **Step 2:** `npx jest src/catalog` — expected FAIL (module missing).
- [ ] **Step 3:** Implement `html.ts`, `woo.ts` (raw shapes validated with zod; `price` fields not read; attribute values from `terms[].name`).
- [ ] **Step 4:** `npx jest src/catalog` — PASS.
- [ ] **Step 5:** Add tables, `npm run db:generate -w @seo/api`, service (upsert by id inside one transaction after all fetches succeed, so a failed sync keeps old data), processor, controller, module, env.
- [ ] **Step 6:** Live check (free, no search credits): start API, `POST /catalog/sync`, then `GET /catalog/groups`. Expected: group 36 present and its descendants hold products. Record counts.
- [ ] **Step 7:** `npm run typecheck -w @seo/api` and commit `feat(catalog): sync products and posts from website`.

### Task 2: Search client with cache and credit budget

**Files:**
- Create: `apps/api/src/search/{url.ts,geekflare.client.ts,serp.service.ts,budget.ts,search.module.ts}`
- Modify: `apps/api/src/db/schema.ts` (`serp_cache(normKey, query, kind, results json, fetchedAt)`)
- Test: `apps/api/src/search/{url.spec.ts,geekflare.client.spec.ts,serp.service.spec.ts,budget.spec.ts}`

**Interfaces:**
- Produces: `normalizeUrl(u:string):string`; `overlap(a:string[], b:string[]):number` (first 10 unique normalized URLs of each); `SerpResult={url:string; title:string; snippet:string; position:number}`; `class GeekflareClient { search(query:string): Promise<{results:SerpResult[]; creditsLeft:number|null}>; related(query:string): Promise<{questions:string[]; related:string[]; creditsLeft:number|null}> }` throwing `SearchError(code:'NO_CREDIT'|'FAILED'|'NO_KEY')`; `SerpService.get(query:string): Promise<{results:SerpResult[]; cached:boolean; fetchedAt:string}>`; `SerpService.isFresh(query):boolean`; `allocate<T extends {groupId:number|null; rank:number}>(items:T[], cap:number):T[]` (round-robin over groups, each group in rank order).

- [ ] **Step 1: Write failing tests.**

```ts
expect(normalizeUrl('HTTPS://www.Hupuna.com/mang-pe/?srsltid=x#a')).toBe('hupuna.com/mang-pe');
expect(normalizeUrl('http://hupuna.com/mang-pe')).toBe('hupuna.com/mang-pe');
expect(overlap(['http://a.com/1', 'https://www.a.com/1/', 'https://b.com'], ['https://a.com/1?x=1'])).toBe(1);
expect(allocate([{ groupId: 1, rank: 1 }, { groupId: 1, rank: 2 }, { groupId: 1, rank: 3 }, { groupId: 2, rank: 4 }], 3).map((x) => x.rank)).toEqual([1, 4, 2]);
```
Client with fake fetch: body `{query, location:'vn', limit:20}` and header `x-api-key`; HTTP 500 retried up to 3 times then `FAILED`; HTTP 402 or header `x-geekflare-credits-remaining: 0` on failure gives `NO_CREDIT` without retry; results without `url` are dropped; error message never contains the key; two calls are spaced at least 1000 ms (injected clock).
`related()` sends `serp:true` and maps `people_also_ask[].question`, `related[].text`, missing arrays to `[]`; one attempt only.
Service: second `get` of the same keyword (different accents/spacing of case) hits cache and does not call the client; an entry older than 30 days is fetched again; a failed fetch caches nothing.

- [ ] **Step 2:** `npx jest src/search` — FAIL.
- [ ] **Step 3:** Implement the four files. Cache key is `nfc` + lowercase + collapsed spaces (accents kept: Google results differ with and without accents).
- [ ] **Step 4:** `npx jest src/search` — PASS. Commit `feat(search): geekflare client, cache and budget`.

### Task 3: Collect keywords (step 2)

**Files:**
- Create: `apps/api/src/rules/keyword/expand.rules.ts`, `apps/api/src/rules/keyword/preflight.rules.ts`, `apps/api/src/research/{keyword.ts,collect.service.ts,research.service.ts,research.processor.ts,research.controller.ts,research.module.ts}`, `apps/api/prompts/kw-expand.md`
- Modify: `apps/api/src/db/schema.ts` (`research_runs`, `keywords`)
- Test: `apps/api/src/research/keyword.spec.ts`, `apps/api/src/rules/keyword/expand.rules.spec.ts`, `apps/api/src/research/collect.service.spec.ts`

**Interfaces:**
- Produces: `normKey(s:string):string` = `deaccent` + collapsed spaces; `dedupe<T extends {text:string; source:Source}>(items:T[]):T[]` keeping order of preference `seed` > `paa` > `related` > `ai`, and among equals the accented form.
- Produces: `Source='seed'|'ai'|'paa'|'related'`; `ExpandInput={seed:string; variants:{text:string; basedOn:string}[]; productFacts:string[]; deliveryAreas:string[]; competitors:string[]}`; `expandRules:Rule<ExpandInput>[]` for KW-01..KW-05; `preflightRules` for PF-01, PF-04 (W), PF-06, PF-08 (W). PF-03 is the unique-id test of all rule sets.
- Run status: `collecting|filtering|awaiting_budget|searching|clustering|done|failed`.
- Endpoints: `POST /research/runs {seeds:string[1..5], groupId:number, auto:boolean}`; `GET /research/runs`; `GET /research/runs/:id` -> run, keywords, clusters, notes.

- [ ] **Step 1: Write failing tests.**

```ts
expect(normKey('  Thùng   Carton ')).toBe('thung carton');
expect(normKey('thùng carton'.normalize('NFD'))).toBe('thung carton');
expect(dedupe([{ text: 'thung carton', source: 'ai' }, { text: 'thùng carton', source: 'ai' }])).toEqual([{ text: 'thùng carton', source: 'ai' }]);
```
Rule cases (pass and fail for each): KW-01 `basedOn` not found in `productFacts` or `deliveryAreas` fails; KW-03 51 variants fails, variant containing a competitor fails; KW-04 `thùng carton giá 5000đ`, `thùng carton khuyến mãi`, area not in `deliveryAreas` fail; KW-05 `thùng carton` + `thung  carton` fails; KW-02 unknown source fails.
Collect service with fake AI and fake search: seeds always saved; failing variants are removed and the run continues (note stored); `related()` throwing only adds a note; empty `deliveryAreas` sends the instruction "không sinh theo địa danh"; PF-01 stops a run whose group has no product.

- [ ] **Step 2:** `npx jest src/research src/rules/keyword` — FAIL.
- [ ] **Step 3:** Implement. Variants are checked per item; invalid items go through `runWithFixes` (2 rounds), what still fails is dropped with a note. The seed `related()` try is not made here: it is spent only after the budget approval (Task 5).
- [ ] **Step 4:** Tests PASS, typecheck, `db:generate`. Commit `feat(research): collect keywords from seeds and catalog`.

### Task 4: Filter and review (step 3)

**Files:**
- Create: `apps/api/src/rules/keyword/filter.rules.ts`, `apps/api/src/research/filter.service.ts`, `apps/api/prompts/kw-filter.md`
- Modify: `research.processor.ts`, `research.controller.ts`
- Test: `apps/api/src/rules/keyword/filter.rules.spec.ts`, `apps/api/src/research/filter.service.spec.ts`

**Interfaces:**
- Produces: `DropReason='khac_nganh'|'ten_doi_thu'|'khong_ban_san_pham_nay'|'trung_bien_the'|'luot_tim_thap'|'y_dinh_khong_phuc_vu'`; `Verdict={id:number; keep:boolean; dropReason:DropReason|null; groupId:number|null; confidence:number; reason:string}`; `FilterInput={inputIds:number[]; verdicts:Verdict[]; groupIds:number[]; hasVolume:boolean}`; `filterRules` for FI-01..FI-03, FI-05, G-04 (reason non-empty, at most 2 sentences, not only "vì phù hợp"/"vì liên quan"), G-14 (each input id exactly once, no unknown id), G-05 (0..1).
- Endpoints: `PATCH /research/keywords/:id {status?, groupId?, reset?:boolean}`.

- [ ] **Step 1: Write failing tests:** pass and fail case per rule; service: competitor keywords dropped by code with `ten_doi_thu` before any AI call; batches of 30; confidence 0.69 gives status `review`, 0.7 keeps AI status; a batch missing one id is retried and, still wrong after 2 fixes, all its keywords get `review` with note (none lost); dropped keywords remain stored; after filtering the run is `awaiting_budget`; PATCH writes `edited`, `editedBy`, `editedAt`, `reset` clears them.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit `feat(research): filter keywords with reviewable AI verdicts`.

### Task 5: Budget gate, lookups and clustering (step 4)

**Files:**
- Create: `apps/api/src/research/{cluster.ts,serp-step.service.ts,cluster.service.ts}`, `apps/api/src/rules/keyword/cluster.rules.ts`, `apps/api/prompts/{cl-pair.md,cl-name.md}`
- Modify: `apps/api/src/db/schema.ts` (`clusters`), processor, controller
- Test: `apps/api/src/research/{cluster.spec.ts,serp-step.service.spec.ts,cluster.service.spec.ts}`, `apps/api/src/rules/keyword/cluster.rules.spec.ts`

**Interfaces:**
- Consumes: `overlap`, `allocate`, `SerpService`, `SearchError`.
- Produces: `Item={id:number; urls:string[]; volume:number|null; rank:number}`; `clusterKeywords(items:Item[], decide:(item:Item, head:Item, shared:number)=>Promise<{merge:boolean; reason:string}>): Promise<{headId:number; memberIds:number[]; reasons:string[]}[]>`; `pickHead(members:Item[], first:Item):Item`; `ownPosition(results:SerpResult[], domain:string):number|null`; `Quote={need:number; cached:number; credits:number; cap:number; waiting:number}`.
- `PF-07` in preflight rules: cache older than 30 days must be refetched.
- Endpoints: `GET /research/runs/:id/quote`; `POST /research/runs/:id/search {lookups:number}`; `PATCH /research/clusters/:id {name?, headKeywordId?, intent?, reset?}`; `PATCH /research/keywords/:id {clusterId?}`; `POST /research/runs/:id/rerun {step:'filter'|'cluster', confirm:boolean}` -> 409 with `{lostEdits:number}` when edits exist and `confirm` is false.

- [ ] **Step 1: Write failing tests.**

`clusterKeywords`, with `u(...n)` making URL lists: 7 shared joins without calling `decide`; 3 shared opens a new cluster without calling `decide`; 5 shared calls `decide` and follows it; B shares 7 with A, C shares 7 with B but 3 with head A gives C its own cluster; with two matching heads the larger overlap wins; items processed by `rank`.
`pickHead`: highest volume wins; without volume the member with the largest total overlap wins only if every member shares at least 4 with it, else `first`.
Rules: pass and fail per CL-01..CL-06 (CL-02 reason must contain the shared count; CL-04 name over 6 words or intent outside the four fails; CL-05 fewer than 3 evidence URLs among the head top 10 fails).
SERP step: nothing searched when `lookups` is 0 or the run is not `awaiting_budget`; `lookups` above cap 20 rejected with 400; cached keywords do not consume lookups; the seed `related()` tries count toward `lookups` and add `paa`/`related` keywords marked `review`; one `FAILED` marks that keyword `failed` and the next is still searched; fewer than 5 usable results marks `failed`; `NO_CREDIT` stops searching, keeps results, adds note; keywords beyond the budget stay `pending`.
Cluster service: failed/pending keywords are not clustered; AI pair decision that fails rules twice means no merge and a queued note; naming that fails rules twice keeps the head keyword as name, intent empty, flagged; `ownPosition` finds `hupuna.com` with `www` and query; rerun with edits and no confirm returns the count.

- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS, `db:generate`, typecheck. Commit `feat(research): search budget gate and SERP-overlap clustering`.

### Task 6: Web pages

**Files:**
- Create: `apps/web/src/app/data/page.tsx` + `data/_components/{sync-panel.tsx,company-form.tsx,product-list.tsx}`; `apps/web/src/app/research/page.tsx` + `research/_components/new-run-form.tsx`, `run-list.tsx`; `apps/web/src/app/research/[id]/page.tsx` + `_components/{keyword-table.tsx,budget-gate.tsx,cluster-list.tsx}`
- Modify: `apps/web/src/app/page.tsx` (links), `packages/shared/src/research.schema.ts`
- Test: `packages/shared/src/research.schema.test.ts`

**Interfaces:**
- Consumes: endpoints of Tasks 1, 3, 4, 5; `callBe(schema, path, init)`, `effective`, `isEdited`.
- Produces: zod schemas `CompanyInfoSchema`, `ProductGroupSchema`, `CreateRunSchema`, `RunDetailSchema`, `QuoteSchema`; API controllers validate bodies with the same schemas.

- [ ] **Step 1:** Read `apps/web/AGENTS.md` and the Next 16 docs it points to before writing pages.
- [ ] **Step 2:** Failing schema tests: `CreateRunSchema` rejects 0 and 6 seeds, blank seed; `CompanyInfoSchema` trims and drops empty list entries.
- [ ] **Step 3:** Implement schemas, then pages: loading, empty, error and success state on each; keyword table filters "Cần xem" / "Đã loại" / sub-group; edited rows show "đã sửa" and "Quay về bản AI"; budget gate shows need, cached, credits, remaining and a confirm button; rerun shows the lost-edit count before confirming.
- [ ] **Step 4:** `npm run test -w @seo/shared`, `npm run typecheck -w @seo/web`, `npm run lint -w @seo/web`, `npm run build -w @seo/web`. Commit `feat(web): data and keyword research pages`.

### Task 7: Optional Keyword Planner CSV and end-to-end check

**Files:**
- Create: `apps/api/src/research/planner-csv.ts`; Test: `planner-csv.spec.ts`
- Modify: controller (`POST /research/runs/:id/volume`), run page upload control

**Interfaces:**
- Produces: `parsePlannerCsv(buf:Buffer): {keyword:string; volume:number|null}[]` — UTF-16LE tab-separated or UTF-8 comma-separated, header row located by a column named `Keyword`; range `1K – 10K` gives the midpoint 5500; empty gives null.

- [ ] **Step 1:** Failing tests for both encodings, range, empty, missing header (throws with Vietnamese message), unmatched keywords ignored. **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS. Commit.
- [ ] **Step 5:** Full verification: `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` at repo root.
- [ ] **Step 6:** Live run on group "Hộp carton" with one seed. **Ask the user before spending credits**, proposing 10 lookups. Check in the browser: sync, run, filter review, budget gate, clusters, edit and revert. Record credits used.
- [ ] **Step 7:** Update `CLAUDE.md` (SERP provider Geekflare, new modules). Commit `docs: keyword research notes`.

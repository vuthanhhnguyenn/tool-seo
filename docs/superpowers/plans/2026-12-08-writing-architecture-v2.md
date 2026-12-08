# Writing Architecture v2 Implementation Plan

> **For agentic workers:** implement your task only. Steps use checkbox (`- [ ]`) syntax.

**Goal:** the article writer plans with a brief and keyword set, writes all sections in parallel with per-section scope, blocks only on real harm (price, commitments, Hupuna claims, onpage checklist), and proposes whole-article review edits.

**Architecture:** wave 0 fixes every shared contract (zod schemas, pydantic models, SQLite columns, task kinds). Then Nest rules, the writer brief/outline/draft/review services and the web screens are built on it in separate files.

**Tech Stack:** Python FastAPI + anthropic SDK (`apps/writer`, pytest via `uv run pytest`), NestJS (`apps/api`, jest), Next.js + React (`apps/web`, vitest), zod (`packages/shared`).

**Spec:** `docs/superpowers/specs/2026-12-08-writing-architecture-v2-design.md` (Vietnamese). Section numbers below (§6.4 etc.) refer to it. Read the spec section your task names before coding.

## Global Constraints

- UI text, prompts, error messages: Vietnamese with full diacritics, tone of existing buttons.
- No new npm or Python dependency. No new API key. Secrets only in `.env`, never printed or committed.
- Catalog is reference only: no `⟦SP-x⟧` markers, no `claims` produced, no per-section `sourceIds` (§4).
- Article and outline rules use only levels `H` and `W` (§7). Rule sets for keyword research and competitor research are untouched. The engine (`core/rules/engine/*`) is untouched.
- Modules `apps/api/src/modules/keyword-research` and `modules/competitor-research` are not edited. Writer reads competitor data only via `GET competitors/runs/:id/handoff`, `.../report` and `.../semantic-keywords`.
- `packages/shared/src/*.schema.ts` and `apps/writer/writer/models.py` describe the same JSON; both change only in Task 0.
- Old saved articles (outline with `goal`/`sourceIds`, draft with `claims`) must still open and be writable.
- Commits: plan's message, repo git identity, no AI attribution trailer.

## Review Focus

- Two sections finish out of order and one fails after its retry: saved draft keeps outline order, failed section empty with `incomplete`, others intact (Task 6 test).
- User edits a finished section while others still stream: on `done` the user's text is PUT over the AI save, untouched sections keep AI text (Task 7 test).
- Competitor run deleted (404) or without insight (409): brief still builds, outline still generates (Task 3 test).
- A price present in `facts` is not flagged; "phù hợp nhất" is not flagged; "Hupuna là đơn vị hàng đầu" is flagged H when `facts` is silent (Task 1 tests).
- `draft/review` while the user autosaves: PUT draft succeeds (no lock) (Task 8 test).

---

### Task 0: contracts scaffold

**Files:**
- Modify: `packages/shared/src/writing.schema.ts`, `packages/shared/src/rules.schema.ts`, `apps/writer/writer/models.py`, `apps/writer/writer/store.py`, `apps/writer/writer/llm.py`
- Test: `packages/shared/src/writing.schema.test.ts`, `apps/writer/tests/test_store.py`, `apps/writer/tests/test_llm.py`

**Interfaces (produces, exact names):**
- `OutlineSection`: add `angle: str` (validator: if missing, copy `goal`), `mustCover: list[str] = []`, `terms: list[str] = []`, `needsData: list[str] = []`; `goal` and `sourceIds` become optional and are dropped on dump. `Outline`: add `reader: str = ""`, `articleGoal: str = ""`, `entities: list[str] = []`.
- `KeywordItem {keyword: str, source: "seed"|"paa"|"suggest"|"competitor"|"heading"|"ai"|"user", volume: int|None}`; `KeywordSet {longTail: KeywordItem[], lsi: KeywordItem[], semantic: KeywordItem[]}`.
- `OutlineBrief`: add `keywordSet: KeywordSet` (default empty), `competitorHeadings: list[str] = []`, `facts: str = ""`; existing fields stay.
- `ArticleCreate` / `ArticleDetail`: add `facts: str = ""` (max 2000), `competitorRunId: int|None = None`. New `ArticleFacts {facts: str, competitorRunId: int|None}` body for `PUT /writing/articles/{id}/facts`.
- `ArticleCheckRequest` and `OutlineCheckRequest`: `sources` optional (ignored), add `facts: str = ""`, `catalogText: str = ""`; article request adds `terms: string[][]` (per section) and `longTail: string[]`.
- `ArticleDraft.claims` optional, default `[]`.
- `ReviewEdit {sectionIndex: int, quote: str, replacement: str, reason: str, kind: "lap_y"|"lac_de"|"dai_dong"|"mau_thuan"|"loi_chan"|"thieu_y"}`; `ReviewEdits {edits: ReviewEdit[] (max 12)}`.
- `ExportPackage`: add `faqSchema: str = ""`.
- SQLite: `articles.facts TEXT NOT NULL DEFAULT ''`, `articles.competitor_run_id INTEGER`, `ai_calls.duration_ms INTEGER`, added with `ALTER TABLE` at startup when missing. `Store.log_call(..., duration_ms: int | None = None)`.
- `llm.TASK_KIND` adds `"intro": "writing"`, `"review": "polish"`; `Llm` measures each call and passes `duration_ms` to `log_call`.

- [ ] **Step 1: failing tests**: zod: `OutlineSectionSchema` parses an old section `{heading, level, goal, secondary, sourceIds, targetWords}` and a new one with `angle, mustCover, terms, needsData`; `ArticleCheckRequestSchema` accepts a body without `sources`. pytest `test_old_outline_section_gets_angle_from_goal`, `test_columns_added_to_old_database` (create DB with old schema, open `Store`, columns exist), `test_calls_record_duration`.
- [ ] **Step 2: run** `npm test -w @seo/shared; cd apps/writer && uv run pytest -q`: FAIL.
- [ ] **Step 3: implement** the interfaces above; existing code keeps compiling (new fields optional or defaulted).
- [ ] **Step 4: run** `npm run build:shared && npm test -w @seo/shared && npx tsc --noEmit -p apps/web && npx tsc --noEmit -p apps/api && cd apps/writer && uv run pytest -q`: PASS.
- [ ] **Step 5: commit** `feat(shared): contracts for writing architecture v2`

### Task 1: rules re-tiered (Nest)

**Files:**
- Modify: `apps/api/src/core/rules/article/{structure,style,surface,source}.rules.ts`, `apps/api/src/core/rules/outline/{brief,outline}.rules.ts`, `outline/outline.type.ts`, `article/article.type.ts`, `config/phrases.vi.json`, `config/rule-config.ts`, `judge/judge.ts`, `management/rule-registry.ts`, `rules.controller.ts`, `rule-sets.ts`
- Test: the matching `*.spec.ts` files, `step-rules.spec.ts`, `judge/judge.spec.ts`

**Interfaces:** consumes Task 0 request schemas. Rules read `facts`, `catalogText`, per-section `terms`, `longTail` from the check context instead of `sources`.

- [ ] **Step 1: failing tests** (jest, one `it` each): every row of spec §7 table and the outline list under it: removed rules absent from the article set (WR-02, WR-13, WR-15, WR-20, WR-22, WR-37, G-02, source G-10, old OL-21); level changes asserted from the rule set (`rule.level`); WR-14 does not flag "phù hợp nhất", "nhất là", flags "tốt nhất" at W; WR-60 flags "giá 25.000đ" H, not when `facts` contains "25.000đ"; WR-61 flags "Hupuna là đơn vị hàng đầu" and "Hupuna có 10 năm kinh nghiệm" H, not when `facts` says it; G-01 article flags "miễn phí giao hàng" unless in `facts`; WR-62 flags "thùng dày 5 mm" W unless "5 mm" in `catalogText`; WR-63 flags a near-duplicate sentence across two sections; WR-64 flags a section holding under half its `terms`; WR-50 flags a term 5 times in the article; WR-17 position checks H, density moved to WR-65 W; OL-01, OL-03, OL-10, G-07 H; OL-23, OL-24 W; G-20 is the internal-terms rule; judge criteria all W, source criteria removed; registry title of every article/outline id matches the rule's meaning.
- [ ] **Step 2: run** `npm test -w @seo/api -- src/core/rules`: FAIL.
- [ ] **Step 3: implement** per spec §7. `rules.controller` passes `facts`, `catalogText`, `terms`, `longTail` into the check context for both `check` and `check-outline`. Update `judge:eval` golden files if their ids changed.
- [ ] **Step 4: run** `npm test -w @seo/api -- src/core/rules && npx tsc --noEmit -p apps/api && npm run lint -w @seo/api`: PASS.
- [ ] **Step 5: commit** `feat(rules): block only real harm in articles, everything else is advice`

### Task 2: suggest endpoint (Nest core)

**Files:**
- Create: `apps/api/src/core/search/search.controller.ts`, `search.controller.spec.ts`
- Modify: `apps/api/src/core/search/search.module.ts`

**Interfaces:** produces `POST /search/suggest` body `{queries: string[] (1..6)}` → `{suggestions: string[]}` (Google and DDG merged, deduplicated, order kept), using the existing `SuggestClient` and its store. Failures of one source return the other's; both failing return `[]` with 200.

- [ ] **Step 1: failing tests**: merges and dedups; one source null still returns the other; body with 7 queries → 400.
- [ ] **Step 2: run** `npm test -w @seo/api -- src/core/search`: FAIL.
- [ ] **Step 3: implement.**
- [ ] **Step 4: run** `npm test -w @seo/api -- src/core/search && npx tsc --noEmit -p apps/api`: PASS.
- [ ] **Step 5: commit** `feat(search): suggest endpoint for the writer`

### Task 3: writer brief and keyword set

**Files:**
- Create: `apps/writer/writer/brief.py`, `apps/writer/writer/keywords.py`, `apps/writer/scripts/bakeoff.py`, `apps/writer/tests/test_brief.py`, `apps/writer/tests/test_keywords.py`
- Modify: `apps/writer/writer/be_client.py`, `sources.py`, `context.py`, `routes_articles.py`, `views.py`
- Test: `apps/writer/tests/test_be_client.py`, `apps/writer/tests/test_articles.py`

**Interfaces:**
- Produces `build_brief(store, be, article, locked: list[str]) -> tuple[dict, list[dict], str]`: (brief per `OutlineBrief`, catalog references `[{name, text}]`, `catalog_text`), spec §6.2. `render_reference(catalog) -> str`, `render_facts(article, company) -> str` in `context.py`.
- `build_keyword_set(article, report: dict|None, suggestions: list[str], pack: dict|None) -> dict` in `keywords.py`, spec §6.2 table: long-tail (≥4 words or question and contains a focus word, max 15, deaccented dedup); `lsi` (max 20) and `semantic` (max 18) are the `selected` items of `pack` by `kind`, source `competitor`. Do NOT compute LSI yourself.
- `BeClient.competitor_handoff(run_id) -> dict|None` (404/409 → None), `competitor_report(run_id) -> dict|None`, `suggest(queries) -> list[str]` (error → []), `competitor_semantic(run_id) -> dict|None` (`GET competitors/runs/:id/semantic-keywords`; empty body, null or error → None; shape `SemanticKeywordPackSchema` in `packages/shared/src/competitor.schema.ts`).
- `PUT /writing/articles/{id}/facts` with `ArticleFacts`; `POST /writing/articles` stores `facts`, `competitorRunId`.
- `scripts/bakeoff.py <article_id>`: spec §9; writes `data/bakeoff-<date>.md` shuffled and anonymized plus a key file.

- [ ] **Step 1: failing tests**: `test_brief_uses_competitor_topics_and_headings`, `test_brief_without_run`, `test_brief_when_handoff_404_or_409`, `test_catalog_ranked_and_capped_at_12`, `test_long_tail_filters`, `test_only_selected_lsi_and_semantic_are_used`, `test_empty_semantic_pack`, `test_keyword_set_without_suggestions`, `test_facts_saved_and_returned`.
- [ ] **Step 2: run** `cd apps/writer && uv run pytest -q`: FAIL.
- [ ] **Step 3: implement.** `sources.build_sources` no longer emits ids for citation.
- [ ] **Step 4: run** `uv run pytest -q`: PASS.
- [ ] **Step 5: commit** `feat(writer): brief with competitor data and keyword set`

### Task 4: writer outline

**Files:**
- Modify: `apps/writer/writer/outline_service.py`, `apps/writer/writer/ideas_service.py` (if it reads `goal`), `apps/writer/prompts/planner.md`, `prompts/task-outline.md`, `prompts/task-outline-fix.md`, `prompts/task-outline-edit.md`
- Test: `apps/writer/tests/test_outline.py`

**Interfaces:** consumes Task 3 `build_brief`, Task 0 models. `generate`: one `json_call("outline")` with 2,500 tokens; on `LlmIncomplete` one retry with the shorter-answer line from §6.3; then FAQ filtered to verbatim PAA; when the keyword set's `semantic` group is empty, fill it from `entities` (source `ai`), otherwise send it to the planner and keep it; check with code rules only (`useJudge: false`), no auto-fix loop. New `POST /writing/articles/{id}/outline/fix` (SSE) runs `outline-fix` once on current findings and saves a version.

- [ ] **Step 1: failing tests**: `test_outline_one_call_no_judge_no_fix`, `test_cut_outline_retried_once_then_error`, `test_faq_kept_only_if_verbatim_paa`, `test_entities_fill_semantic_only_when_empty`, `test_outline_fix_on_demand_saves_version`; rewrite tests asserting the old fix loop.
- [ ] **Step 2: run** `uv run pytest -q`: FAIL.
- [ ] **Step 3: implement** + prompts per §6.3, §8 (including the FAB/PAS and FAQ-length lines).
- [ ] **Step 4: run** `uv run pytest -q`: PASS.
- [ ] **Step 5: commit** `feat(writer): outline with scope per section in one AI call`

### Task 5: web outline tab and forms

**Files:**
- Create: `apps/web/src/app/writing/[id]/_components/brief-card.tsx`, `keyword-card.tsx`, `apps/web/src/app/writing/[id]/_utils/keyword-set.ts`, `keyword-set.test.ts`
- Modify: `apps/web/src/app/writing/[id]/_components/outline-editor.tsx`, `outline-section.tsx`, `editor.tsx`, `apps/web/src/app/writing/_components/new-article.tsx`, `apps/web/src/app/competitors/_components/send-to-writing-modal.tsx`, `apps/web/src/app/writing/[id]/_utils/outline-ops.ts`, `outline-ops.test.ts`

**Interfaces:** consumes Task 0 schemas, Task 3 `PUT facts`, Task 4 `outline/fix`. `keyword-set.ts`: `removeKeyword(set, group, keyword)`, `addKeyword(set, group, keyword)` (source `user`, deaccented dedup).

- [ ] **Step 1: failing tests** (vitest): add/remove keyword keep other groups; adding a deaccented duplicate is ignored; outline-ops edits `mustCover` and `terms` chips.
- [ ] **Step 2: run** `npm test -w @seo/web`: FAIL.
- [ ] **Step 3: implement** spec §10 "Tab Dàn ý" and forms; modal sends `competitorRunId` of the run being viewed and no longer copies the LSI/semantic block into notes (the rest of the notes and the `semanticItems` display stay).
- [ ] **Step 4: run** `npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web`: PASS.
- [ ] **Step 5: commit** `feat(web): brief, keyword set and scoped outline sections`

### Task 6: writer parallel drafting

**Files:**
- Modify: `apps/writer/writer/draft_service.py`, `parts.py`, `export_service.py`, `apps/writer/prompts/writer.md`, `prompts/task-section.md`, `prompts/task-faq.md`
- Create: `apps/writer/prompts/task-intro.md`
- Delete: `apps/writer/writer/citations.py` (only if nothing else imports it)
- Test: `apps/writer/tests/test_draft.py`, `apps/writer/tests/test_export.py`

**Interfaces:** consumes Task 3 `build_brief`, `render_reference`, `render_facts`. `generate` per §6.4 (concurrency from `settings.writer_concurrency`, default 4, add to `config.py`; retry once after 2 s on 429/5xx/timeout); `regenerate` uses the same section packet; check body sends `facts`, `catalogText`, `terms`, `longTail`, no `sources`. `approve` no longer runs the judge. Export adds `faqSchema` (FAQPage JSON-LD).

- [ ] **Step 1: failing tests**: `test_sections_written_in_parallel_saved_in_order` (fake LLM finishing in reverse), `test_failed_section_retried_once_then_left_empty`, `test_packet_lists_other_sections_scope`, `test_no_citation_markers_or_claims`, `test_check_body_has_facts_and_terms`, `test_approve_does_not_call_judge`, `test_export_has_faq_schema`; rewrite tests asserting sequential writing or markers.
- [ ] **Step 2: run** `uv run pytest -q`: FAIL.
- [ ] **Step 3: implement** + prompts per §8. `config.py` may be edited for `writer_concurrency` only.
- [ ] **Step 4: run** `uv run pytest -q`: PASS.
- [ ] **Step 5: commit** `feat(writer): write all sections in parallel with per-section scope`

### Task 7: web draft tab

**Files:**
- Create: `apps/web/src/app/writing/[id]/_utils/draft-stream.ts`, `draft-stream.test.ts`
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx`, `draft-section.tsx`, `rule-panel.tsx`, `seo-panel.tsx`, `apps/web/src/app/writing/[id]/_utils/seo-check.ts`, `seo-check.test.ts`

**Interfaces:** consumes Task 0 schemas and the SSE contracts of §6.4 and §6.6. `draft-stream.ts`: `applyEvent(state, event)` (interleaved `section_start`/`delta`/`section_end` by index), `mergeUserEdits(saved: DraftDoc, edited: Record<number, string>): DraftDoc`.

- [ ] **Step 1: failing tests**: interleaved deltas land in the right sections; a failed `section_end` marks the section; `mergeUserEdits` keeps user text only for edited indexes; seo-check reports terms coverage and long-tail used.
- [ ] **Step 2: run** `npm test -w @seo/web`: FAIL.
- [ ] **Step 3: implement** spec §10 "Tab Bài viết": all boxes at once, edit finished sections, PUT merged doc on `done`, "Viết lại mục này", rule panel groups H / W, yellow WR-62 and red `[CẦN BỔ SUNG]` highlights, auto `draft/review` after `done` replacing the auto `draft/fix` (`askFixesAfterRemount`), "Rà lại cả bài" button, approve/export disabled with H. Also a button "AI sửa lỗi chặn (N)" (spec §6.6): calls `draft/fix` with no `ruleId` and shows its Accept/Discard proposals; N counts H findings not passed, excluding WR-24 and findings of title or meta; disabled at 0; next to it "còn K chỗ [CẦN BỔ SUNG] bạn tự điền" when K > 0. Test the count.
- [ ] **Step 4: run** `npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web`: PASS.
- [ ] **Step 5: commit** `feat(web): parallel drafting, grouped findings and whole-article review`

### Task 8: writer review endpoint

**Files:**
- Modify: `apps/writer/writer/edit_service.py`, `apps/writer/writer/routes_draft.py`
- Create: `apps/writer/prompts/task-review.md`
- Test: `apps/writer/tests/test_edit.py`

**Interfaces:** produces `POST /writing/articles/{id}/draft/review` (SSE, `sse()` without lock): events `status`, `proposal {sectionIndex, text, findings}` (same as `draft/fix`), `error`. One `json_call("review", ..., ReviewEdits, 2000)`; inputs per §6.6; edits whose `quote` is not found are dropped; `thieu_y` inserts after `quote`; skipped findings excluded.

- [ ] **Step 1: failing tests**: `test_review_groups_edits_into_proposals`, `test_review_drops_edit_with_unknown_quote`, `test_review_inserts_missing_idea_after_quote`, `test_review_saves_nothing`, `test_saving_works_while_review_streams`, and for `draft/fix` with no `ruleId` (spec §6.6): `test_fix_all_touches_only_sections_with_h_findings`, `test_fix_all_leaves_wr24_to_the_user`, `test_fix_all_places_wr17_in_intro_or_last_section`.
- [ ] **Step 2: run** `uv run pytest -q`: FAIL.
- [ ] **Step 3: implement.**
- [ ] **Step 4: run** `uv run pytest -q`: PASS.
- [ ] **Step 5: commit** `feat(writer): whole-article review as accept/discard proposals`

### Task 10: let the user pass blocking findings (after Tasks 5–8)

**Files:**
- Modify: `apps/writer/writer/{edit_service,export_service,draft_service}.py`, `apps/web/src/app/writing/[id]/_components/{draft-editor,export-tab,outline-editor}.tsx` (or the files Tasks 5 and 7 moved this code into)
- Test: `apps/writer/tests/test_{edit,export,draft}.py` and the matching web tests

**Interfaces:** consumes the existing `skips` (`POST/DELETE /writing/articles/{id}/skips`, `{ruleId, quote, reason}`, reason ≥ 5 chars). Spec §6.7: every finding can be passed, H included.

- [ ] **Step 1: failing tests**: an H finding can be skipped; an H finding of the current outline report can be skipped before any draft exists; approve succeeds when every H finding is skipped and fails with `BLOCKED` while one is not; drafting starts when every outline H finding is skipped; removing a skip returns an approved article to draft. Update any older test that asserts H cannot be skipped.
- [ ] **Step 2: run** `cd apps/writer && uv run pytest -q`: FAIL.
- [ ] **Step 3: implement.** One button label, "Cho qua", on H and W findings in the outline and article panels; passed findings show the reason and "Hủy cho qua"; the approve, export and write buttons count only findings not passed. Also: "Tạo dàn ý" on the outline tab saves an unsaved "Thông tin của Hupuna" box first (today it is only saved by its own button).
- [ ] **Step 4: run** `cd apps/writer && uv run pytest -q && cd ../.. && npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web`: PASS.
- [ ] **Step 5: commit** `feat(writing): pass blocking findings with a reason`

### Task 9: docs

**Files:** Modify: `CLAUDE.md`, `apps/writer/README.md`, `apps/writer/.env.example`, `docs/setup.md`

- [ ] **Step 1:** apply spec §15 to `CLAUDE.md`; README and `.env.example` list `WRITER_CONCURRENCY` and the per-task model variables; remove `CLAUDE_API`, `WRITER_MODEL` mentions.
- [ ] **Step 2: verify** `grep -n "truy được về một bản ghi catalog\|hhtechapi\|Sonnet 5.5" CLAUDE.md apps/writer/README.md` prints nothing.
- [ ] **Step 3: commit** `docs: writing architecture v2`

## Parallel run

| Wave | Task | Model (exact `provider/model#variant`) | Fallback chain | Files it owns | Verify command |
|---|---|---|---|---|---|
| 0 | 0 contracts scaffold | opencode-go/glm-5.3 | deepseek-v4.1-flash | packages/shared/src/{writing,rules}.schema.ts (+tests), apps/writer/writer/{models,store,llm}.py, apps/writer/tests/test_{store,llm}.py | npm run build:shared && npm test -w @seo/shared && npx tsc --noEmit -p apps/web && npx tsc --noEmit -p apps/api && cd apps/writer && uv run pytest -q |
| 1 | 1 rules re-tiered | opencode-go/glm-5.3 | deepseek-v4.1-flash | apps/api/src/core/rules/** (except engine/) | npm test -w @seo/api -- src/core/rules && npx tsc --noEmit -p apps/api && npm run lint -w @seo/api |
| 1 | 2 suggest endpoint | opencode-go/deepseek-v4.1-flash | glm-5.3 | apps/api/src/core/search/{search.controller,search.controller.spec,search.module}.ts | npm test -w @seo/api -- src/core/search && npx tsc --noEmit -p apps/api |
| 1 | 3 writer brief + keyword set | opencode-go/glm-5.3 | deepseek-v4.1-flash | apps/writer/writer/{brief,keywords,be_client,sources,context,routes_articles,views}.py, apps/writer/scripts/bakeoff.py, apps/writer/tests/test_{brief,keywords,be_client,articles}.py | cd apps/writer && uv run pytest -q |
| 2 | 4 writer outline | opencode-go/glm-5.3 | deepseek-v4.1-flash | apps/writer/writer/{outline_service,ideas_service}.py, apps/writer/prompts/{planner,task-outline,task-outline-fix,task-outline-edit}.md, apps/writer/tests/test_outline.py | cd apps/writer && uv run pytest -q |
| 2 | 5 web outline + forms | opencode-go/deepseek-v4.1-flash | glm-5.3 | apps/web/src/app/writing/[id]/_components/{brief-card,keyword-card,outline-editor,outline-section,editor}.tsx, apps/web/src/app/writing/[id]/_utils/{keyword-set,outline-ops}{,.test}.ts, apps/web/src/app/writing/_components/new-article.tsx, apps/web/src/app/competitors/_components/send-to-writing-modal.tsx | npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web |
| 3 | 6 writer parallel drafting | opencode-go/glm-5.3 | deepseek-v4.1-flash | apps/writer/writer/{draft_service,parts,export_service,config,citations}.py, apps/writer/prompts/{writer,task-section,task-faq,task-intro}.md, apps/writer/tests/test_{draft,export}.py | cd apps/writer && uv run pytest -q |
| 3 | 7 web draft tab | opencode-go/qwen4-max | minimax-m4 > glm-5.3 | apps/web/src/app/writing/[id]/_components/{draft-editor,draft-section,rule-panel,seo-panel}.tsx, apps/web/src/app/writing/[id]/_utils/{draft-stream,seo-check}{,.test}.ts | npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web |
| 3 | 8 writer review endpoint | opencode-go/glm-5.3 | deepseek-v4.1-flash | apps/writer/writer/{edit_service,routes_draft}.py, apps/writer/prompts/task-review.md, apps/writer/tests/test_edit.py | cd apps/writer && uv run pytest -q |
| 4 | 10 pass blocking findings | opencode-go/glm-5.3 | minimax-m4 > qwen4-max | apps/writer/writer/{edit_service,export_service,draft_service}.py, apps/web/src/app/writing/[id]/_components/{draft-editor,export-tab,outline-editor}.tsx, apps/writer/tests/test_{edit,export,draft}.py | cd apps/writer && uv run pytest -q && cd ../.. && npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web |
| 4 | 9 docs | opencode-go/deepseek-v4.1-flash | glm-5.3 | CLAUDE.md, apps/writer/README.md, apps/writer/.env.example, docs/setup.md | grep check in Task 9 step 2 |

Concurrency cap: 3
Integration check after each wave: `npm run build:shared`; `npm test -w @seo/api`; `npm test -w @seo/web`; `npx tsc --noEmit -p apps/web`; `npm run lint -w @seo/web`; `cd apps/writer && uv run pytest -q`; after wave 3 also `npm run build -w @seo/web` and one real article timed against spec §13.

Decisions:
- Wave 0 holds every shared contract (zod, pydantic, SQLite columns, task kinds) because Tasks 1, 3–8 all consume them; models.py, store.py, llm.py and both schema files are then off limits.
- Spec phase "Rule" became Task 1; the new core search endpoint split out as Task 2 (different files, light).
- Phase "Brief và dàn ý" split into writer brief (Task 3), writer outline (Task 4, consumes 3) and web (Task 5); 4 and 5 run together because they share no file.
- Phase "Viết song song" and "Rà cả bài": writer split into Task 6 (draft_service) and Task 8 (edit_service) which share no file; all web draft work is one task (Task 7) because both touch draft-editor.tsx.
- Models per user: glm-5.3 for hard writer and rule work, deepseek-v4.1-flash for endpoint, web and docs; each falls back to the other.
- 2026-12-08, user: Task 7 (web draft tab) needs a stronger model, so it moved to qwen4-max (fallback minimax-m4, then glm-5.3), not deepseek.
- Task 8 moved after Task 6 (not beside it): EditService subclasses DraftService and calls its check, _write and _context, which Task 6 changes.
- The model bake-off script ships in Task 3; choosing the writing model is the user's call after running it, not a task.

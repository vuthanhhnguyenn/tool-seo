# Draft Fix Proposals Implementation Plan

> **For agentic workers:** implement your task only. Steps use checkbox (`- [ ]`) syntax.

**Goal:** the article unlocks as soon as it is written; AI fixes arrive as per-section proposals the user accepts or discards.

**Architecture:** the writer stops repairing during `draft/generate`; `draft/fix` now streams `proposal` events and saves nothing. The web keeps one proposal per section and asks for them right after writing.

**Tech Stack:** Python FastAPI (`apps/writer`), Next.js + React (`apps/web`), vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-07-draft-fix-proposals-design.md`

## Global Constraints

- UI text and error messages are Vietnamese, in the tone of the existing buttons.
- No new dependency, no new API key, no change to rules or prompt files.
- Nothing an AI proposes is saved until the user accepts it.
- The judge runs only on "Chấm kỹ (AI)" (`draft/check` with `useJudge: true`).
- No new endpoint: `POST draft/fix` body `{ruleId, quote}` serves both cases (`ruleId: null` = every fixable finding). This replaces the `draft/fix-proposals` name in the spec.

## Contract between the two tasks

`POST writing/articles/{id}/draft/fix` (SSE). Events, in order:

- `status` `{message}`
- zero or more `proposal` `{sectionIndex: number, text: string, claims: Claim[], findings: {ruleId, message, quote}[]}`, one per section, emitted as each section finishes (any order). `sectionIndex` -1 is the sapo.
- `error` `{message}` only when the whole request fails.

No `report`, `done`, `section_start`, `delta` or `section_end` events from this endpoint. `draft/ai-edit` is unchanged.

`draft/fix` must NOT hold the article lock: it saves nothing, and `PUT draft` (autosave) is refused while the lock is held. Stream it without `locked_sse`.

## Review Focus

- While proposals are streaming, the user's autosave (`PUT draft`) and "Bỏ qua" succeed.
- The user leaves the draft tab: the fix stream is aborted; coming back, "Đề xuất sửa lỗi" asks again. Proposals are not stored.

- A section whose rewrite is cut off or fails: no proposal for it, one `status` line saying so, the other sections still arrive.
- Findings without a quote, or whose quote is in no section: ignored, a `status` line "Không có đoạn nào cần sửa" when nothing is left.
- The user types in a section while proposals are still arriving: that section's proposal (present or late) is dropped.
- The user starts "Viết lại cả bài" while proposals are pending or shown: all proposals are cleared.
- Skipped findings (`article["skips"]`) never produce a proposal.

---

### Task 1: writer — no repair while writing, fixes become proposals

**Files:**
- Modify: `apps/writer/writer/draft_service.py`, `apps/writer/writer/edit_service.py`, `apps/writer/writer/llm.py`, `apps/writer/writer/routes_draft.py`, `apps/writer/writer/sse.py`
- Test: `apps/writer/tests/test_draft.py`, `apps/writer/tests/test_edit.py`, `apps/writer/tests/test_llm.py`

**Interfaces:**
- Produces: the `draft/fix` events above. `EditService.fix(article_id, rule_id, quote, user) -> Iterator[str]` keeps its signature.

- [ ] **Step 1: failing tests**
  - `test_writing_checks_with_code_only_and_rewrites_nothing`: after `draft/generate` with `be.article_reports = [report("B", quote=<text of a section>)]`, `[t for t, *_ in llm.asked]` has no `"section-fix"`, `be.article_calls` has length 1 with `useJudge is False`, the draft is saved with that report.
  - `test_fix_proposes_per_section_and_saves_nothing`: two sections each holding a quoted `B` finding give two `proposal` events with the right `sectionIndex`, new `text` and `findings`; `draftVersionId` is unchanged.
  - `test_a_cut_rewrite_gives_no_proposal`: one stream raises `LlmIncomplete` → only the other section is proposed.
  - `test_skipped_findings_get_no_proposal`.
  - `test_saving_works_while_proposals_stream`: with the `draft/fix` stream open (first event read, not finished), `PUT draft` returns 200.
  - `test_claude_calls_leave_more_room_for_thinking` in `test_llm.py`: `_request("section-fix", ...)` on a `claude-*` model has `max_tokens == 100 + 4000`; on `qwen3.8-flash` it is `100 + 2000`.
  - Rewrite or delete the existing tests that assert repair-during-generate or save-during-fix (`test_only_the_part_holding_the_quote_is_rewritten`, `test_a_worse_rewrite_is_dropped_and_unmatched_findings_are_left`, `test_every_ai_judged_check_asks_the_judge_even_with_code_findings`, the two `test_fixing_*` tests) so they state the new behaviour.
- [ ] **Step 2: run** `cd apps/writer && uv run pytest -q` — new tests FAIL.
- [ ] **Step 3: implement**
  - `DraftService.generate`: after FAQ, `report = self.check(doc, assemble(...), sources, False)`, emit `report`, save, emit `done`. Remove `repair` and `MAX_FIXES` (nothing else may still use them after step 3).
  - `EditService.fix`: check with `judge=False`; choose findings as today (all fixable minus skips, or the named one, falling back to the stored report so a judge finding can still be fixed); group by the section whose text holds the quote; rewrite each with task `"section-fix"` and the same question lines `repair` builds today; run at most 3 sections at once with `concurrent.futures.ThreadPoolExecutor(max_workers=3)` and `as_completed`; build each part with `make_part` exactly as `DraftService._write` does; yield `proposal` only for complete, non-empty parts. Never call `_save` or `set_report`. If the SQLite store is not safe to log AI calls from worker threads, make `Store.log_call` safe rather than dropping the log (and add `apps/writer/writer/store.py` to your changes).
  - `routes_draft.py` / `sse.py`: stream `draft/fix` without taking the article lock.
  - `llm.py`: headroom is 4000 for models starting with `claude`, 2000 otherwise.
- [ ] **Step 4: run** `uv run pytest -q` — all PASS.
- [ ] **Step 5: commit** `fix(writer): unlock the article after writing and propose rule fixes per section`

### Task 2: web — one proposal per section, accept or discard

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx`, `apps/web/src/app/writing/[id]/_components/draft-section.tsx`
- Create: `apps/web/src/app/writing/[id]/_utils/proposals.ts`
- Test: `apps/web/src/app/writing/[id]/_utils/proposals.test.ts`

**Interfaces:**
- Consumes: the `draft/fix` events above; `DiffView({before, after})` from `./diff-view`.
- Produces: `type FixProposal = {text: string; claims: Claims; findings: {ruleId: string; message: string; quote: string | null}[]; before: string}`, `type FixProposals = Record<number, FixProposal>`, `addProposal(all, index, proposal, currentText): FixProposals` (ignored when `currentText !== proposal.before`), `dropProposal(all, index): FixProposals`.

- [ ] **Step 1: failing tests** in `proposals.test.ts`: adding keeps other sections; adding is ignored when the section's text changed since the request; dropping removes only that index.
- [ ] **Step 2: run** `npm test -w @seo/web` — FAIL.
- [ ] **Step 3: implement**
  - A second `useStream()` for fixes, so the editor is not disabled while proposals arrive. `before` is the section text at request time.
  - `askFixes(body)`: flush autosave, post `draft/fix`, collect `proposal` with `addProposal` against the latest text (use a ref); show `status`/`error`.
  - "Tự sửa tất cả lỗi" is renamed "Đề xuất sửa lỗi" and calls `askFixes({ruleId: null, quote: null})`; the per-finding "AI sửa" calls it with that finding.
  - After `draft/generate` finishes with a report that has an `H` or `B` finding with a quote, call `askFixes` for all, once. `replace(done)` may remount the editor: keep this working in that case.
  - In `DraftSection`: new optional props `fix?: FixProposal`, `acceptFix`, `discardFix`. When `fix` is set, show the finding messages, `DiffView` from `fix.before` to `fix.text`, and buttons "Nhận" and "Bỏ".
  - Above the sections: a spinner with "AI đang nghĩ đề xuất sửa…" and a "Dừng" button while the fix stream runs; "Nhận tất cả (N)" when N ≥ 2.
  - Findings with level `H` or `B` but no quote (title length, meta, keyword placement) cannot be proposed: after the fix stream ends, show "N lỗi cần sửa tay, xem bảng quy tắc".
  - Accept = the existing `setText(index, text, claims)` (autosave then re-checks with code rules). Typing in a section drops its proposal. Writing, regenerating or restoring clears all proposals. "Nhận tất cả" must apply every proposal to one document, not call `setText` N times on a stale `doc`.
- [ ] **Step 4: run** `npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web` — PASS.
- [ ] **Step 5: commit** `feat(web): accept or discard AI rule fixes per section`

## Parallel run

| Wave | Task | Model (exact `provider/model#variant`) | Fallback chain | Files it owns | Verify command |
|---|---|---|---|---|---|
| 1 | 1 writer | opencode-go/glm-5.3-flash | glm-5.3 > minimax-m4 > qwen4-max > hy4 | apps/writer/writer/{draft_service,edit_service,llm,store,routes_draft,sse}.py, apps/writer/tests/test_{draft,edit,llm}.py | cd apps/writer && uv run pytest -q |
| 1 | 2 web | opencode-go/deepseek-v4.1-flash | glm-5.3-flash > glm-5.3 > hy4 > minimax-m4 > qwen4-max | apps/web/src/app/writing/[id]/_components/{draft-editor,draft-section}.tsx, apps/web/src/app/writing/[id]/_utils/proposals{,.test}.ts | npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web |

Concurrency cap: 2
Integration check after the wave: `cd apps/writer && uv run pytest -q`; `npm run build:shared`; `npm test -w @seo/web`; `npm run build -w @seo/web`; then time one real article: last section written → editor unlocked must be under 5 seconds.

Decisions:
- No wave 0: the two tasks share no file; the SSE contract is fixed in this plan.
- One endpoint instead of two: `draft/fix` already carries `{ruleId, quote}`.
- Task 1 is hard (parallel streaming calls), Task 2 ordinary.
- Both worktrees must start from a commit that contains today's uncommitted changes to `llm.py` and `draft-section.tsx`.

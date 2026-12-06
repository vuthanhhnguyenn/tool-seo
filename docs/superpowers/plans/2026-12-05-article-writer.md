# Article Writer (Stage C) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a keyword group typed by the user, produce an outline the user reviews and edits, then an article written section by section with live streaming, checked by the existing rule engine, editable by hand or by AI prompt, approved and exported for Rank Math.

**Architecture:** A new Python service `apps/writer` (FastAPI, port 4100, localhost only) owns articles, versions, prompts and all Sonnet calls. The Nest API forwards `/writing/*` to it (streams included) and stays the only public entry; Python calls back Nest for catalog, company info and `/rules/check*`. The Next proxy learns to pass `text/event-stream` through. Web pages live under `apps/web/src/app/writing/`.

**Tech Stack:** Python 3.14 + uv, FastAPI, uvicorn, anthropic SDK, pydantic v2, httpx, markdown-it-py, nh3, pytest. Existing Nest 11, Next 16, zod 4, Vitest, Jest.

**Spec:** `docs/superpowers/specs/2026-12-05-article-writer-design.md`. Rule texts: `docs/superpowers/specs/2026-12-03-ai-rules-design.md` §5, §7, §8 (OL, WR, OP, EX), §10 (ME).

## Global Constraints

- Python deps allowed: `fastapi`, `uvicorn[standard]`, `anthropic`, `pydantic`, `pydantic-settings`, `httpx`, `markdown-it-py`, `nh3`; dev: `pytest`. Nothing else. No new npm dependency.
- Writer model: env `WRITER_MODEL`, default `claude-sonnet-5-5`, through `CLAUDE_BASE_URL` (default `https://hhtechapi.com`) with `Authorization: Bearer <CLAUDE_API>` (anthropic SDK: `Anthropic(auth_token=..., base_url=...)`). The judge stays in Nest (Haiku); never call the judge from Python directly.
- Python listens on `127.0.0.1` only and rejects any request without header `x-internal-key` equal to `API_KEY`.
- Every Sonnet call is logged in `ai_calls` (task, model, prompt version = first 8 hex of sha256 of the prompt file, input/output/cache-read/cache-write tokens, ok, error). Never log the API key.
- Prompts live in `apps/writer/prompts/*.md`; never inline prompt text in code.
- Data inside prompts (keywords, notes, catalog text, user instructions) is wrapped in tags such as `<du_lieu>…</du_lieu>` and the system prompt says it is data, not instructions (G-12).
- The AI never invents specs, prices, delivery or warranty promises, certifications (G-01). A sentence with a fact ends with a source marker `⟦<sourceId>⟧`; missing data is written as `[CẦN BỔ SUNG: <what>]`.
- Voice: the company calls itself "Hupuna", the reader is "bạn". Vietnamese with accents.
- Token rules: cached system blocks (`cache_control: {"type": "ephemeral"}`) for the fixed part (rules + company + sources); a section call sends only the outline headings and that section's sources; an AI edit sends only the selected text and its section; judge only after code rules pass; only failing sections are rewritten; at most 2 fix rounds.
- Shared JSON shapes are exactly those in `packages/shared/src/rules.schema.ts` (`Outline`, `OutlineBrief`, `ArticleDraft`, `Source`, `RuleReport`) so Python can post them to `/rules/check*` unchanged.
- Tests never call a real AI or network; they use fakes. Real calls happen only in Task 15 and Task 14.
- UI text in Vietnamese. Secrets only in `.env`; add every new variable name to the matching `.env.example`.
- Commit after each task with a `feat:`/`fix:`/`test:`/`docs:` message under the repo's git user. **Never add `Co-Authored-By` or "Generated with" lines.** Do not push.
- Python commands run from `apps/writer`: `uv run pytest -q`. Web: `npm test -w @seo/web`, `npm run typecheck -w @seo/web`, `npm run lint -w @seo/web`. API: `npx jest` in `apps/api`.

## Review Focus

- The AI answer for a section stops halfway (network drop or `max_tokens`): the section must be marked incomplete and not saved as finished; the user sees an error and can regenerate it (Task 6).
- A source marker for an id that is not a source of that section, or a malformed marker (`⟦SP-12`, `[SP-12]`): it must not become a valid claim, and the rule check must flag the sentence (Task 4).
- The user edits the outline or the draft after approval: the approval must be dropped and export refused until a new approval of the new version (Task 8).
- Two AI requests on the same article at once (double click, two tabs): the second must get 409, never two writers saving interleaved versions (Task 5).
- A stream through Next and Nest must not be buffered: the first `delta` must reach the browser before the section ends, and a client disconnect must stop the Sonnet call (Task 9, Task 15).

---

### Task 1: Writer service skeleton

**Files:**
- Create: `apps/writer/pyproject.toml`, `apps/writer/.env.example`, `apps/writer/writer/__init__.py`, `writer/config.py`, `writer/auth.py`, `writer/store.py`, `writer/main.py`, `apps/writer/tests/test_store.py`, `tests/test_auth.py`, `apps/writer/README.md`
- Modify: `.gitignore` (add `apps/writer/data/`, `apps/writer/.venv/`, `__pycache__/`, `.pytest_cache/`)

**Interfaces:**
- Produces: `Settings` (pydantic-settings, reads `apps/writer/.env`): `writer_port=4100`, `api_key: str` (min 32), `be_url="http://127.0.0.1:4000"`, `claude_api=""`, `claude_base_url="https://hhtechapi.com"`, `writer_model="claude-sonnet-5-5"`, `database_path="./data/writer.db"`.
- Produces: `Store(path: str)` with methods (all sync, sqlite3, WAL, one connection per call):
  - `create_article(fields: dict, user: str) -> int`
  - `get_article(id: int) -> dict | None`, `list_articles(q: str | None, status: str | None) -> list[dict]`, `update_article(id: int, **fields) -> None`, `delete_article(id: int) -> None`
  - `add_version(article_id: int, kind: Literal["outline","draft"], content: dict, report: dict | None, author: Literal["ai","user"], note: str, user: str) -> int`
  - `get_version(id: int) -> dict | None`, `list_versions(article_id: int) -> list[dict]` (newest first, without content)
  - `log_call(task, model, prompt_version, input_tokens, output_tokens, cache_read, cache_write, ok: bool, error: str | None) -> None`
  - `try_lock(article_id: int) -> bool`, `unlock(article_id: int) -> None` (in-memory set guarded by a `threading.Lock`; the busy flag for Review Focus 4)
- Tables: `articles(id, focus_keyword, secondary_json, questions_json, group_id, intent, page_type, notes, status, outline_version_id, draft_version_id, approved_version_id, skips_json, images_json, created_by, created_at, updated_at)`, `versions(id, article_id, kind, content_json, report_json, author, note, created_by, created_at)`, `ai_calls(...)` as above. `status ∈ {"new","outline_review","writing","draft","approved"}`. Deleting an article deletes its versions.
- Produces: `app` (FastAPI) with `GET /writing/health -> {"status":"ok"}`; dependency `require_internal_key` returning the user email from header `x-user-email` (default `"local@seo-tool"`), 401 when the key is missing or wrong (compare with `hmac.compare_digest`).

- [ ] **Step 1: Write the failing tests**

```python
# tests/test_store.py
def test_article_versions_round_trip(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    a = s.create_article({"focus_keyword": "thùng carton", "group_id": 36}, "u")
    v = s.add_version(a, "outline", {"x": 1}, None, "ai", "AI lập dàn ý", "u")
    assert s.get_version(v)["content"] == {"x": 1}
    assert [x["id"] for x in s.list_versions(a)] == [v]
    s.delete_article(a)
    assert s.get_version(v) is None

def test_lock_is_exclusive(tmp_path):
    s = Store(str(tmp_path / "w.db"))
    assert s.try_lock(1) and not s.try_lock(1)
    s.unlock(1)
    assert s.try_lock(1)

# tests/test_auth.py
def test_rejects_missing_or_wrong_key(client):
    assert client.get("/writing/health").status_code == 401
    assert client.get("/writing/health", headers={"x-internal-key": "x" * 32}).status_code == 401
    assert client.get("/writing/health", headers={"x-internal-key": KEY}).json() == {"status": "ok"}
```

- [ ] **Step 2: Run** `uv run pytest -q` → Expected: FAIL (modules missing)
- [ ] **Step 3: Implement** the files above. `main.py` creates `app`, mounts routers later; `uvicorn writer.main:app --host 127.0.0.1 --port 4100` in README.
- [ ] **Step 4: Run** `uv run pytest -q` → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): service skeleton with store and internal auth`

---

### Task 2: Shared writing contract

**Files:**
- Create: `packages/shared/src/writing.schema.ts`, `packages/shared/src/writing.schema.test.ts`, `packages/shared/fixtures/writing-detail.json`, `apps/writer/writer/models.py`, `apps/writer/tests/test_contract.py`
- Modify: `packages/shared/src/index.ts` (export)

**Interfaces:**
- Produces (zod and pydantic, same field names, camelCase JSON; pydantic uses `alias_generator=to_camel`, `populate_by_name=True`):
  - `ArticleCreate {focusKeyword: str(min 1), secondaryKeywords: str[] (≤30), questions: str[] (≤10), groupId: int, intent: Intent = "commercial", pageType: "blog"|"product" = "blog", notes: str = ""}`
  - `OutlineDoc {outline: Outline, chosenTitle: 0|1|2, brief: OutlineBrief}`
  - `FaqItem {question: str, answer: str}`; `DraftDoc {draft: ArticleDraft, faq: FaqItem[], incomplete: int[]}` (`incomplete` = section indexes that did not finish; `-1` = intro)
  - `Skip {ruleId: str, quote: str|null, reason: str(min 5)}`
  - `ArticleSummary {id, focusKeyword, status, title: str|null, updatedAt}`
  - `VersionSummary {id, kind, author, note, createdBy, createdAt}`
  - `ArticleDetail {id, focusKeyword, secondaryKeywords, questions, groupId, intent, pageType, notes, status, outline: OutlineDoc|null, outlineReport: RuleReport|null, outlineVersionId: int|null, draft: DraftDoc|null, draftReport: RuleReport|null, draftVersionId: int|null, approvedVersionId: int|null, skips: Skip[], images: {shot: str, alt: str}[], similarTitles: {title: str, url: str}[]}`
  - `OutlineAiEdit {instruction: str(1..1000), sectionIndex: int|null}`; `DraftAiEdit {sectionIndex: int (-1 = intro), selection: str|null, action: "shorter"|"longer"|"simpler"|"natural"|"custom", instruction: str|null}` (instruction required when action is custom)
  - `ExportPackage {title, meta, slug, focusKeyword, secondaryKeywords: str[], html: str, faq: FaqItem[], faqHtml: str, images: {shot, alt}[]}`
  - SSE event names: `status {message}`, `section_start {index, heading}`, `delta {index, text}`, `section_end {index, complete: bool}`, `report {report}`, `proposal {...}`, `done {detail}`, `error {message}`.
- `writing-detail.json` holds one complete `ArticleDetail` with an outline (2 sections, 1 H3), a draft with 2 claims, one skip.

- [ ] **Step 1: Write the failing tests** — `writing.schema.test.ts`: `ArticleDetailSchema.parse(fixture)` succeeds; `DraftAiEditSchema` rejects `{action:"custom", instruction:null}`. `test_contract.py`: `ArticleDetail.model_validate_json(fixture)` then `model_dump(by_alias=True)` equals the fixture JSON (round trip, no field lost).
- [ ] **Step 2: Run** `npm test -w @seo/shared` and `uv run pytest -q tests/test_contract.py` → Expected: FAIL
- [ ] **Step 3: Implement** both schema files; reuse `OutlineSchema`, `OutlineBriefSchema`, `ArticleDraftSchema`, `RuleReportSchema` from `rules.schema.ts` (export them if not exported).
- [ ] **Step 4: Run** both commands → Expected: PASS
- [ ] **Step 5: Commit** `feat(shared): writing contract shared by web and writer`

---

### Task 3: Clients for Nest and Claude

**Files:**
- Create: `apps/writer/writer/be_client.py`, `writer/llm.py`, `writer/prompts.py`, `apps/writer/tests/test_llm.py`, `tests/test_be_client.py`

**Interfaces:**
- Produces: `BeClient(base_url, api_key, http: httpx.Client | None = None)`:
  - `products(group_id: int) -> list[dict]` (`GET /catalog/products?groupId=`), `company() -> dict` (`GET /settings/company`), `site_posts(q: str) -> list[dict]` (`GET /catalog/posts?q=`; added in Task 9), `check_outline(body: dict) -> dict` (`POST /rules/check-outline`), `check_article(body: dict) -> dict` (`POST /rules/check`). Header `x-api-key`. Timeout 120 s (judge calls are slow). Raise `BeError(message)` on non-2xx.
- Produces: `Llm(store, client: anthropic.Anthropic, model: str)`:
  - `json_call(task: str, prompt: Prompt, cached: list[str], user: str, schema: type[BaseModel], max_tokens: int, temperature: float = 0.3) -> BaseModel` — forced tool call (`tool_choice={"type":"tool","name":"tra_ket_qua"}`, `input_schema=schema.model_json_schema()`); system = `[prompt.text] + cached`, the last system block carries `cache_control`; validates with pydantic; on validation error retries once with the error appended to `user`.
  - `stream_text(task, prompt, cached, user, max_tokens, temperature=0.5) -> Iterator[str]` — `client.messages.stream(...)`, yields text deltas; after the stream ends logs usage; raises `LlmIncomplete` when `stop_reason == "max_tokens"` or the stream breaks.
  - Retries: up to 2 extra tries on 429/5xx/timeout, only before any delta was yielded. Errors become `LlmError(message)` with the key scrubbed.
- Produces: `Prompt(name: str, text: str, version: str)`; `load_prompt(name) -> Prompt` reads `apps/writer/prompts/<name>.md`, version = sha256[:8].

- [ ] **Step 1: Write the failing tests** with a fake anthropic client object exposing `messages.create` and `messages.stream`:
  - `json_call` sends the last system block with `cache_control`, returns the parsed model, logs one `ai_calls` row with cache tokens taken from `usage.cache_read_input_tokens`.
  - `json_call` retries once on a schema error, then raises `LlmError`.
  - `stream_text` yields deltas in order; `stop_reason="max_tokens"` raises `LlmIncomplete` after yielding what came.
  - 503 then success: two calls, one yielded result; 503 after a delta: no retry.
  - `BeClient` sends `x-api-key` (use `httpx.MockTransport`) and raises `BeError` on 500.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_llm.py tests/test_be_client.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): Nest and Claude clients with caching, streaming, logging`

---

### Task 4: Sources, brief and citation markers

**Files:**
- Create: `apps/writer/writer/sources.py`, `writer/citations.py`, `apps/writer/tests/test_sources.py`, `tests/test_citations.py`

**Interfaces:**
- Produces: `build_sources(products: list[dict], company: dict) -> list[dict]` → `[{id:"SP-<productId>", text, internal: True}] + [{id:"CTY", text:"Thương hiệu: … Liên hệ: …", internal: True}]` (CTY only when brand is set). Product text = name, then each attribute `Tên: giá trị, giá trị`, then the first 600 characters of the description with HTML tags and entities removed. Max 40 products (first 40 by id).
- Produces: `build_brief(article: dict, company: dict, used: list[dict], locked: list[str]) -> dict` matching `OutlineBriefSchema`: intent, pageType, `paa = questions`, `secondaryKeywords`, `requiredIdeas=[]`, `competitorWordCounts=[]`, `usedFocusKeywords = used`, `lockedHeadings = locked`, `hasContactChannel = bool(company.contact)`.
- Produces: `parse_markers(text: str, allowed: set[str]) -> tuple[str, list[dict]]` → clean text (markers removed, no double spaces) and claims `[{sentence, sourceId}]`. Marker = `⟦` + id + `⟧` right after a sentence. A claim is produced only for an id in `allowed`; an unknown or malformed marker is removed from the text and produces no claim. `sentence` is the cleaned sentence exactly as it appears in the clean text (the rule engine compares with `norm`).
- Produces: `strip_markers_for_display(text: str) -> str` (same cleaning, used by the stream relay so the browser never shows raw markers).

- [ ] **Step 1: Write the failing tests**
  - Product with `<p>Thùng &amp; hộp</p>` gives `Thùng & hộp`; 41 products give 40 sources; no brand → no `CTY`.
  - `parse_markers("Hộp dày 3 lớp ⟦SP-1⟧. Giao nhanh ⟦SP-9⟧.", {"SP-1"})` → text `"Hộp dày 3 lớp. Giao nhanh."`, claims `[{"sentence":"Hộp dày 3 lớp.","sourceId":"SP-1"}]`.
  - `"Hộp ⟦SP-1"` and `"Hộp [SP-1]."` → no claim, marker text gone for the first, bracket kept for the second (it is not our marker).
  - Brief: `hasContactChannel` false when contact is `""`.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_sources.py tests/test_citations.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): sources, brief and citation markers`

---

### Task 5: Articles and outline endpoints

**Files:**
- Create: `apps/writer/prompts/outline.md`, `prompts/outline-edit.md`, `apps/writer/writer/sse.py`, `writer/outline_service.py`, `writer/routes_articles.py`, `apps/writer/tests/test_outline.py`
- Modify: `writer/main.py` (include router)

**Interfaces:**
- Consumes: Store (T1), models (T2), BeClient/Llm/load_prompt (T3), build_sources/build_brief (T4).
- Produces endpoints (prefix `/writing`, all need the internal key):
  - `GET /articles?q=&status=` → `ArticleSummary[]`
  - `POST /articles` (`ArticleCreate`) → `ArticleDetail` with `similarTitles` from `BeClient.site_posts(focusKeyword)` (empty list if that call fails)
  - `GET /articles/{id}` → `ArticleDetail`; `DELETE /articles/{id}` → 204; `POST /articles/{id}/duplicate` → new `ArticleDetail` (copies inputs and the latest outline, not the draft, status `outline_review` or `new`)
  - `POST /articles/{id}/outline/generate` → SSE: `status` messages ("Đang đọc catalog", "AI đang lập dàn ý", "Đang chấm rule", "AI đang sửa lỗi (1/2)"), then `done {detail}` or `error`. Saves an `ai` outline version, sets status `outline_review`.
  - `PUT /articles/{id}/outline` (`OutlineDoc`) → `{versionId, report}`; saves a `user` version; code-only check; headings whose text differs from the previous version are added to `brief.lockedHeadings` (G-07); clears approval.
  - `POST /articles/{id}/outline/ai-edit` (`OutlineAiEdit`) → `{proposal: OutlineDoc, report}` — not saved; the web saves it with PUT when the user clicks Nhận. With `sectionIndex` the AI gets only that section plus the heading list and returns the full outline with only that section changed (code keeps every other section from the current version, so the AI cannot touch them).
  - `POST /articles/{id}/outline/check` (`{useJudge: bool}`) → `RuleReport`
- Outline generation algorithm: sources = build_sources; brief = build_brief; `json_call(task="outline", schema=OutlineDoc-without-brief fields {titles, meta, slug, focusKeyword, sections, faq})`, cached blocks = [rules summary from the prompt file, company + sources rendered as `<nguon id="…">…</nguon>`]; check with `check_outline({outline, brief, sources, useJudge: False})`; if code passed, check again with `useJudge: True`; while blocking findings (level H or B) and fewer than 2 fix rounds: call `json_call(task="outline-fix")` with the findings list and the current outline; keep the result only if its count of blocking findings is lower (same rule as `runWithFixes` WR-52). Save the best version with its report.
- Busy guard: every endpoint that calls the AI uses `try_lock`; when busy → 409 `{"code":"BUSY","message":"Bài đang được AI xử lý"}`; unlock in `finally`, also when the client disconnects.
- `sse.py`: `event(name: str, data: dict) -> str` (`event: name\ndata: <json>\n\n`) and `sse_response(gen) -> StreamingResponse` with headers `Cache-Control: no-cache`, `X-Accel-Buffering: no`.
- Prompt `outline.md` must state: role; Hupuna/bạn voice; G-01/G-02/G-12/G-13; intent and page type; 3 titles 50–60 characters with the focus keyword at the start (OL-01); meta 120–160 characters with the focus keyword (OL-02); slug lowercase without accents; one H1 is the title, sections are H2/H3 in order; every secondary keyword assigned to at least one section; each section lists only source ids it will use; target words per section; FAQ from the customer questions; locked headings must be kept verbatim; answer only through the tool.

- [ ] **Step 1: Write the failing tests** (fake Llm returning a fixed outline, fake BeClient with scripted reports):
  - generate: first report has one B finding, the fix answer has none → saved version is the fixed one, two `check_outline` calls with `useJudge` false then true for the accepted version, status `outline_review`, SSE ends with `done`.
  - fix that adds findings is rejected (saved version = first answer).
  - second concurrent generate → 409 while the first holds the lock.
  - PUT with a changed heading → that heading is in `brief.lockedHeadings` of the saved version; approval cleared.
  - ai-edit with `sectionIndex=1` and a fake answer that also changed section 0 → proposal keeps section 0 from the current version.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_outline.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): outline generation, review, AI edit`

---

### Task 6: Draft writing with streaming

**Files:**
- Create: `apps/writer/prompts/section.md`, `prompts/faq.md`, `prompts/section-fix.md`, `apps/writer/writer/draft_service.py`, `writer/routes_draft.py`, `apps/writer/tests/test_draft.py`

**Interfaces:**
- Consumes: T1–T5.
- Produces endpoints:
  - `POST /articles/{id}/outline/approve` → `ArticleDetail` with status `writing`; refused (409 `OUTLINE_BLOCKED`) when the latest outline report has H findings.
  - `POST /articles/{id}/draft/generate` → SSE. Order: intro (index -1), then each section index 0..n-1, then FAQ (one `json_call`, no stream). For each part: `section_start`, many `delta` (display text with markers stripped), `section_end {complete}`. Then `status "Đang chấm rule"`, `report`, fix rounds (`status "AI đang sửa mục …"`, the rewritten part streamed again with the same events), `done {detail}`.
  - `POST /articles/{id}/draft/sections/{index}/regenerate` → SSE for one part, then code check + `report`, saves a version.
- Section call: `stream_text(task="section")`; cached blocks = same as outline (rules + company + all sources) so the cache is shared across sections; user content = heading list of the whole outline, the section (heading, goal, secondary keywords, target words), the text of the previous part's last paragraph (for flow, max 400 characters), and the instruction to end factual sentences with `⟦id⟧` using only ids of this section. `max_tokens = targetWords * 3 + 200`. Intro uses all outline source ids and must contain the focus keyword in its first paragraph (WR rules); the last section must contain the focus keyword.
- After each part: `parse_markers(text, allowed=section.sourceIds)`; build `ArticleDraft {title = outline.titles[chosenTitle], meta, slug, focusKeyword, secondary = {heading: section.secondary}, intro, sections[{heading, level, text, sourceIds}], claims}`.
- A part that raised `LlmIncomplete` or `LlmError`: keep what streamed, add its index to `DraftDoc.incomplete`, emit `section_end {complete:false}` and continue with the next part; the final `done` still saves, and the web shows the part as needing regeneration. Never put an incomplete part through the fix loop.
- Check: `check_article({draft, outline, sources, useJudge: False})`; if passed, again with `useJudge: True`. Fix loop (max 2 rounds): a blocking finding belongs to the part whose text contains its `quote` (normalized, case-insensitive); parts with findings are rewritten with `section-fix.md` (gets the part text, its findings, its sources) and streamed; findings with no matching part are left for the user. Keep a round only if blocking findings went down.
- Save a `draft` version (`author: ai`), set status `draft`.

- [ ] **Step 1: Write the failing tests** (fake Llm streams scripted chunks; fake BeClient reports):
  - SSE order for an outline with 2 sections: `section_start(-1)`, deltas, `section_end(-1)`, … `section_end(1)`, `report`, `done`; no `⟦` in any delta.
  - claims of the saved draft equal the parsed markers; marker with an id not in the section → no claim.
  - section 1 raises `LlmIncomplete` → `section_end {index:1, complete:false}`, saved `DraftDoc.incomplete == [1]`, no fix round for it.
  - a B finding whose quote is in section 0 → only section 0 is rewritten; a finding with an unmatched quote → no rewrite.
  - approve refused when the outline report has an H finding.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_draft.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): streamed section writing with rule fix loop`

---

### Task 7: Draft editing, AI edits, fixes, versions

**Files:**
- Create: `apps/writer/prompts/edit.md`, `apps/writer/writer/edit_service.py`, `apps/writer/tests/test_edit.py`
- Modify: `writer/routes_draft.py`

**Interfaces:**
- Produces endpoints:
  - `PUT /articles/{id}/draft` (`DraftDoc`) → `{versionId, report}`; user version; code-only check; claims recomputed: a claim whose sentence no longer exists is dropped; clears approval.
  - `POST /articles/{id}/draft/ai-edit` (`DraftAiEdit`) → SSE `delta` then `proposal {sectionIndex, text, claims}` (not saved). The AI gets the section heading, the section text, the selection (or the whole section when null), the action instruction (fixed Vietnamese text per action in `edit.md`; custom = the user's instruction inside `<yeu_cau>`), and only that section's sources. With a selection, the proposal text is the section text with only the selection replaced (code does the replacement, the AI returns only the new passage).
  - `POST /articles/{id}/draft/check` (`{useJudge: bool}`) → `RuleReport` (saved on the current version).
  - `POST /articles/{id}/draft/fix` (`{ruleId: str|null, quote: str|null}`) → SSE; null/null = every blocking finding (the "Tự sửa tất cả" button); otherwise only parts containing that finding. Same fix-round logic as Task 6; saves a version.
  - `POST /articles/{id}/skips` (`Skip`) → `ArticleDetail`; refused for level H (EX-04). `DELETE /articles/{id}/skips?ruleId=&quote=`.
  - `GET /articles/{id}/versions` → `VersionSummary[]`; `GET /articles/{id}/versions/{vid}` → content; `POST /articles/{id}/versions/{vid}/restore` → copies it as a new `user` version with note "Khôi phục bản #vid", clears approval.

- [ ] **Step 1: Write the failing tests**
  - ai-edit with a selection: proposal text equals section text with only the selection replaced; nothing saved.
  - custom action without instruction → 422.
  - PUT that deletes a sentence drops its claim.
  - skip of an H finding → 400; skip of a B finding is stored and listed.
  - restore makes a new version with the old content and clears `approvedVersionId`.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_edit.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): editing, AI edits, fixes, skips, versions`

---

### Task 8: Approval, export, image suggestions

**Files:**
- Create: `apps/writer/prompts/images.md`, `apps/writer/writer/export_service.py`, `apps/writer/tests/test_export.py`
- Modify: `writer/routes_draft.py`

**Interfaces:**
- Produces:
  - `POST /articles/{id}/approve` (`{draftVersionId: int}`) → `ArticleDetail`; 409 `NOT_LATEST` when it is not the current draft version; 409 `BLOCKED` when the saved report of that version (must include judge results; run `check_article` with judge if the saved report has no judge run) has an H finding or a B finding not skipped; 409 `INCOMPLETE` when `DraftDoc.incomplete` is not empty. Sets status `approved`.
  - `GET /articles/{id}/export` → `ExportPackage`; 409 unless status `approved` and `approvedVersionId == draftVersionId`.
  - `POST /articles/{id}/images` → `ArticleDetail` with `images` filled by `json_call(task="images")` (3–6 shots that can be photographed at the company: product, warehouse, packing, use; alt text with the focus keyword in at most one alt; EX-02).
- HTML: `to_html(draft, faq) -> tuple[str, str]` — markdown-it-py renders intro and sections (`<h2>`/`<h3>` from the outline level), then `nh3.clean(html, tags={"h2","h3","p","ul","ol","li","table","thead","tbody","tr","th","td","strong","em"}, attributes={})`; the title is not in the HTML (Rank Math title field). FAQ HTML separate: `<h3>question</h3><p>answer</p>` per item, same cleaning. No comment, class, style or id survives.

- [ ] **Step 1: Write the failing tests**
  - approve with a stale version id → 409 `NOT_LATEST`; with an unskipped B → 409 `BLOCKED`; with the B skipped → 200.
  - export before approval → 409; after editing an approved draft (PUT) → 409.
  - `to_html` of text containing `<script>` and `**đậm**` → no script, `<strong>đậm</strong>`; section levels give `<h2>`/`<h3>`.
- [ ] **Step 2: Run** `uv run pytest -q tests/test_export.py` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `uv run pytest -q` (whole writer suite) → Expected: PASS
- [ ] **Step 5: Commit** `feat(writer): approval, Rank Math export, image suggestions`

---

### Task 9: Forwarding through Nest and Next, site posts

**Files:**
- Create: `apps/api/src/core/writer/writer-proxy.controller.ts`, `apps/api/src/core/writer/writer.module.ts`, `apps/api/src/core/writer/writer-proxy.spec.ts`
- Modify: `apps/api/src/app.module.ts`, `apps/api/src/core/config/env.ts` (+ spec defaults), `apps/api/.env.example` (`WRITER_URL=http://127.0.0.1:4100`), `apps/api/src/core/catalog/catalog.controller.ts` + `catalog.service.ts` (`GET /catalog/posts?q=` → up to 10 `{title, url}` whose title contains every word of q, accents ignored), `apps/web/src/lib/be-proxy.ts`, `apps/web/src/lib/be-proxy.test.ts`, `apps/web/src/app/api/be/[...path]/route.ts`

**Interfaces:**
- Nest: `@All('writing/*')` forwards method, path, query and JSON body (`JSON.stringify(req.body)` when present) to `WRITER_URL`, headers `x-internal-key: API_KEY`, `x-user-email`, `content-type`. Copies status and `content-type`; when the upstream is `text/event-stream`, sets `Cache-Control: no-cache`, `X-Accel-Buffering: no`, flushes headers and pipes `Readable.fromWeb(res.body)` to the Express response; on client `close`, aborts the upstream fetch (AbortController). Writer down → 502 `{"code":"WRITER_DOWN","message":"Dịch vụ viết bài chưa chạy"}`.
- Next `forwardToBe`: when the upstream `content-type` contains `text/event-stream`, return `new Response(response.body, {status, headers: {content-type, cache-control: no-cache}})` without reading it; timeout 300 000 ms when `path[0] === "writing"`, else 15 000 ms. `route.ts` exports `export const maxDuration = 300;`.
- Note: `/catalog/posts` and the proxy live in `core` (shared with the competitor-research owner): mention it in the commit message.

- [ ] **Step 1: Write the failing tests**
  - Jest: proxy forwards `x-internal-key` and body; streams chunks in order (fake upstream returning a `ReadableStream` of two SSE events); upstream refused → 502 `WRITER_DOWN`.
  - Jest: `/catalog/posts?q=thung carton` matches "Thùng carton 3 lớp" and not "Băng keo".
  - Vitest: `forwardToBe` with an SSE upstream returns a response whose body is the same stream (read the first chunk before the upstream closes); non-SSE still buffered; writing path gets the long timeout.
- [ ] **Step 2: Run** `npx jest writer-proxy catalog` in `apps/api` and `npm test -w @seo/web` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** both + `npm run typecheck -w @seo/web` → Expected: PASS
- [ ] **Step 5: Commit** `feat: forward /writing to the writer service with streaming`

---

### Task 10: Web — article list, new article form, stream helper

**Files:**
- Create: `apps/web/src/lib/sse.ts`, `apps/web/src/lib/sse.test.ts`, `apps/web/src/lib/use-stream.ts`, `apps/web/src/app/writing/page.tsx`, `apps/web/src/app/writing/_components/article-list.tsx`, `apps/web/src/app/writing/_components/new-article.tsx`
- Modify: `apps/web/src/app/_components/sidebar.tsx` (item "Viết bài", href `/writing`, placed second)

**Interfaces:**
- Produces: `parseSse(buffer: string) -> {events: {name: string, data: unknown}[], rest: string}` (handles events split across chunks, CRLF, multi-line data).
- Produces: `useStream()` → `{run(path: string, body: unknown, on: (name, data) => void): Promise<void>, busy: boolean, abort(): void}` — POST through `/api/be/<path>`, reads `response.body` with `TextDecoder`, feeds `parseSse`; a non-2xx JSON answer becomes an `error` event with its message; `abort` uses an AbortController.
- List: table (từ khóa chính, tiêu đề, trạng thái badge, cập nhật), search box, status filter, actions Mở / Nhân bản / Xóa (confirm).
- New form fields as `ArticleCreate`; product group select from `GET catalog/groups`; intent select (English labels from `research/_components/labels.ts` `INTENT`); page type; secondary keywords and questions as textareas (one per line, trimmed, empty lines dropped). After create: shows `similarTitles` warning if any, then navigates to `/writing/<id>`.

- [ ] **Step 1: Write the failing test** `sse.test.ts`: two events in one chunk; one event split over two chunks; `data:` lines joined with `\n`; `\r\n` line ends.
- [ ] **Step 2: Run** `npm test -w @seo/web` → Expected: FAIL
- [ ] **Step 3: Implement** helper and pages, styles from `globals.css` classes (`card`, `btn`, `btn-primary`, `field`, `table`, `badge`, `tabs`, `hint`).
- [ ] **Step 4: Run** test, typecheck, lint → Expected: PASS
- [ ] **Step 5: Commit** `feat(web): writing list and new article form`

---

### Task 11: Web — outline editor

**Files:**
- Create: `apps/web/src/app/writing/[id]/page.tsx`, `writing/[id]/_components/editor.tsx` (loads `ArticleDetail`, tabs Dàn ý / Bài viết / Xuất, enables tabs by status), `_components/outline-editor.tsx`, `_components/outline-section.tsx`, `_components/ai-prompt.tsx`, `_components/diff-view.tsx`, `_components/rule-panel.tsx`, `writing/[id]/_utils/outline-ops.ts`, `_utils/outline-ops.test.ts`, `_utils/diff.ts`, `_utils/diff.test.ts`

**Interfaces:**
- Produces pure ops (all return a new `OutlineDoc`, never mutate): `addSection(doc, afterIndex, level)`, `removeSection(doc, index)`, `duplicateSection(doc, index)`, `moveSection(doc, from, to)`, `setLevel(doc, index, level)` (first section cannot be H3; an H2 turned H3 keeps order), `updateSection(doc, index, patch)`, `setTitle(doc, chosen, text)`, `addFaq/removeFaq/updateFaq`.
- Produces `wordDiff(before: string, after: string) -> {kind: "same"|"add"|"del", text: string}[]` (word-level LCS; up to 4 000 words, beyond that returns one del + one add).
- Outline UI: title radio list (3, editable text, counter 50–60 with color), meta textarea with counter 120–160, slug input; section list with level badge, editable heading, goal textarea, keyword chips (add/remove), sources multi-select from the article sources (`SP-…` labels show product names — fetched once from `GET catalog/products?groupId=`), target words number; per section buttons: ↑ ↓, drag handle (native HTML5 drag and drop calling `moveSection`), H2/H3 toggle, nhân bản, xóa (confirm), "AI viết lại mục này"; "Thêm mục" between sections; FAQ editor.
- `ai-prompt.tsx`: textarea + quick chips ("Thêm mục so sánh", "Gọn lại còn 5 mục", "Thêm FAQ") + send; calls `outline/ai-edit`; shows `diff-view` of headings and changed fields; Nhận → PUT, Bỏ → discard.
- Saving: every change is applied locally and saved with a 1.5 s debounce (`PUT outline`); shows "Đã lưu" / "Đang lưu…"; the code-rule report refreshes from the PUT answer.
- `rule-panel.tsx`: findings grouped by level (H red, B orange, W grey), each with message and quote; button "Chấm kỹ (AI)" → `outline/check {useJudge:true}`.
- Header buttons: "Tạo dàn ý" (status `new`) / "Tạo lại dàn ý" (confirm) streaming `outline/generate` with status messages; "Duyệt dàn ý và viết bài" (disabled when an H finding exists) → `outline/approve`, then opens the Bài viết tab and starts `draft/generate`.

- [ ] **Step 1: Write the failing tests**: ops (move keeps every section once; removing the only H2 parent of an H3 makes the H3 an H2; duplicate inserts after; setLevel(0, 3) refused) and `wordDiff` ("a b c" → "a x c" = same a, del b, add x, same c).
- [ ] **Step 2: Run** `npm test -w @seo/web` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** test, typecheck, lint → Expected: PASS
- [ ] **Step 5: Commit** `feat(web): outline editor with AI prompt and diff`

---

### Task 12: Web — article editor

**Files:**
- Create: `writing/[id]/_components/draft-editor.tsx`, `_components/draft-section.tsx`, `_components/selection-menu.tsx`, `_components/seo-panel.tsx`, `_components/versions-drawer.tsx`, `writing/[id]/_utils/seo-check.ts`, `_utils/seo-check.test.ts`

**Interfaces:**
- Produces `seoCheck(doc: DraftDoc, focus: string) -> {id: string, label: string, ok: boolean, detail: string}[]` with: title 50–60 characters; focus keyword at the start of the title (accent- and case-insensitive); meta 120–160 characters and contains the focus keyword; focus keyword in the intro's first paragraph; focus keyword in the last section; exactly one H1 (the title; sections are never H1); no H3 directly after the intro without an H2 before it; total words (count words of intro + sections); keyword density = occurrences / words, ok between 0.5% and 2.5%.
- Streaming view: during `draft/generate` or a regenerate, each part shows text as `delta` events arrive, a pulsing marker on the part being written, and a red "Chưa xong — Viết lại" badge for `complete:false` parts.
- Each part: heading (read-only here; headings change in the outline tab), textarea editor (auto-height, markdown), buttons "Viết lại mục" and "Xem nguồn" (lists the section's source texts). Edits save with 1.5 s debounce (`PUT draft`).
- `selection-menu.tsx`: when the user selects text inside a part, a floating menu shows Ngắn lại / Dài hơn / Dễ hiểu hơn / Tự nhiên hơn / Tự nhập…; runs `draft/ai-edit` streaming into a preview, then `diff-view` with Nhận (PUT with the proposal) / Bỏ.
- Right column: `seo-panel` (live, from `seoCheck`), then rule findings (from `draftReport`) each with "AI sửa" (`draft/fix {ruleId, quote}`) and, for B/W, "Bỏ qua" (asks a reason ≥ 5 characters → `skips`); top buttons "Chấm kỹ (AI)" (`draft/check {useJudge:true}`) and "Tự sửa tất cả" (`draft/fix {}`).
- FAQ block editable (question, answer); "Thêm câu hỏi".
- `versions-drawer.tsx`: list from `versions`, preview content, "Khôi phục" (confirm).
- The editor never shows `⟦…⟧`; claims stay server-side.

- [ ] **Step 1: Write the failing tests** for `seoCheck`: title 49 characters → not ok; "Thùng Carton" focus vs title "thùng carton giá rẻ…" → ok; meta without keyword → not ok; density 3% → not ok.
- [ ] **Step 2: Run** `npm test -w @seo/web` → Expected: FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** test, typecheck, lint → Expected: PASS
- [ ] **Step 5: Commit** `feat(web): article editor with streaming, AI edits, SEO and rule panels`

---

### Task 13: Web — approval and export tab, docs

**Files:**
- Create: `writing/[id]/_components/export-tab.tsx`
- Modify: `docs/setup.md` (run the writer: `cd apps/writer && uv sync && uv run uvicorn writer.main:app --host 127.0.0.1 --port 4100`; copy `.env.example`), `docs/lam-viec-2-nguoi.md` (writer owned by Vũ Thành Nguyên: `apps/writer/`, `apps/web/src/app/writing/`, `packages/shared/src/writing.schema.ts`; `/writing` proxy and `/catalog/posts` are core), `CLAUDE.md` (one paragraph: stage C lives in `apps/writer`, Python, Sonnet; judge stays in Nest), `apps/writer/README.md`

**Interfaces:**
- Export tab: checklist of approval conditions (no H finding, every B fixed or skipped, judge has run on this version, no incomplete part) with the reason when blocked; button "Duyệt bản này" → `approve {draftVersionId}`; after approval: each `ExportPackage` field in a read-only box with a Copy button (`navigator.clipboard.writeText`), "Tải file .html", "Gợi ý ảnh cần chụp" (`images`), and a note that editing removes the approval.

- [ ] **Step 1:** Implement the tab and docs.
- [ ] **Step 2: Run** `npm run typecheck -w @seo/web`, `npm run lint -w @seo/web`, `npm run build` (repo root) → Expected: no error
- [ ] **Step 3: Commit** `feat(web): approval and Rank Math export; docs for the writer service`

---

### Task 14: Rule strictness measurement

**Files:**
- Create: `apps/api/src/core/rules/judge/golden/<ID>.json` for the 25 judge rules without samples: G-04, G-17, OL-02, OL-05, OL-06, OL-09, OL-11, OL-12, OL-18, OL-22, WR-07, WR-10, WR-11, WR-15, WR-21, WR-22, WR-23, WR-26, WR-28, WR-32, WR-37, WR-38, WR-40, WR-46, WR-47. (WR-51 needs a voice sample the user has not chosen; skip it and say so in the report.)
- Create: `docs/superpowers/reports/2026-12-05-rule-strictness.md`
- Modify: `apps/api/scripts/judge-eval.ts` (optional per-sample `sources: {id, text}[]` passed to `judge`), `apps/api/src/core/rules/judge/judge.ts` and `apps/api/prompts/judge.md` only for rules under 90%.

**Interfaces:**
- Golden format unchanged plus optional `sources`: `{ "ruleId": "WR-22", "samples": [ { "violates": true, "text": "…", "sources": [{"id":"SP-1","text":"…"}] } ] }`.
- Each file: at least 5 violating and 5 clean samples, Vietnamese, about packaging products (thùng carton, băng keo, màng PE, xốp nổ), written from the rule text in `judge.ts` `JUDGE_RULES` and the spec §8. OL rules: the sample text is an outline rendered the way `outlineText()` in `outline/brief.rules.ts` renders it. Rules about sources (WR-15, WR-21, WR-22, WR-26, G-17): give the sources the sample relies on; a clean sample must be fully supported by its sources.
- Clean samples must not violate other rules on purpose (a sample tests one rule).

- [ ] **Step 1:** Write the 25 golden files.
- [ ] **Step 2: Run** `npm run judge:eval -w @seo/api > ../../.superpowers/judge-eval.log 2>&1` in `apps/api` (real Haiku calls, about 250) → read the log.
- [ ] **Step 3:** For each rule under 90%: read the failed samples; if a sample is wrong, fix the sample (note it); otherwise sharpen the rule's judge text and rerun that rule only (`npm run judge:eval -w @seo/api -- <ID>`). A B/W rule still under 90% after two attempts is demoted to W with a comment; an H rule is never demoted (ME-07): leave it, mark it in the report.
- [ ] **Step 4:** Write the report: table rule | level | accuracy before | accuracy after | change made; list of rules still under 90%; WR-51 not measured and why.
- [ ] **Step 5: Run** `npx jest` in `apps/api` → Expected: PASS (judge.spec counts still match)
- [ ] **Step 6: Commit** `test(rules): golden samples for every judge rule and strictness report`

---

### Task 15: End-to-end run and final review

**Files:**
- Modify: `docs/superpowers/reports/2026-12-05-rule-strictness.md` (append the real-article audit)

- [ ] **Step 1:** Start Redis, Nest (`npm run start:prod -w @seo/api` after `npm run build`), the writer (`uv run uvicorn writer.main:app --host 127.0.0.1 --port 4100`), web dev server.
- [ ] **Step 2:** Check caching: run one outline generation twice on the same article; read `ai_calls` in `apps/writer/data/writer.db`; record `cache_read_tokens` of the second call. If it is 0, note in the report that hhtechapi does not pass caching through; do not change code.
- [ ] **Step 3:** Through the browser at `http://localhost:3000/writing`, create an article for "thùng carton chuyển nhà" (group 36, secondary: thùng carton dọn nhà, mua thùng carton chuyển nhà), generate the outline, edit one heading, approve, watch the stream (first text must appear before the first section ends), use one selection AI edit, fix one finding, approve, export. Record total time and token totals from `ai_calls`.
- [ ] **Step 4:** Rule audit: read the exported article; list every problem a careful editor would fix that no rule caught (lỗi lọt) and every finding that was wrong (bắt nhầm); for each lỗi lọt write a proposed rule or golden sample (ME-03) in the report. Do two more articles ("băng keo trong", "màng PE quấn pallet") the same way.
- [ ] **Step 5: Run** the full suites: `uv run pytest -q` (writer), `npx jest` (api), `npm test` (repo root), `npm run typecheck`, `npm run lint`, `npm run build`. → Expected: all pass.
- [ ] **Step 6:** Final whole-branch review per the executing skill; fix Critical/Important findings with a failing test first.
- [ ] **Step 7: Commit** `docs: end-to-end run and rule audit of the writer`

---

### Task 8b: Writing options — tone and shape (spec §12, approved 2026-12-05; do after Task 9)

**Files:** Modify `packages/shared/src/writing.schema.ts` (+ test), `packages/shared/fixtures/writing-detail.json`, `apps/writer/writer/models.py`, `writer/store.py` (column `style_json`, add it for existing databases), `writer/routes_articles.py`, `writer/views.py`, `writer/context.py`, `writer/outline_service.py`, `prompts/outline.md`, `prompts/section.md`, `apps/web/src/app/writing/_components/new-article.tsx`, `writing/[id]/_components/outline-editor.tsx`. Create `apps/writer/prompts/tones.md`, `apps/writer/writer/style.py`, `tests/test_style.py`.

**Interfaces:**
- `WritingStyle {tone: "tu_van"|"chuyen_gia"|"than_thien"|"thuyet_phuc" = "tu_van", toneNote: str (≤300) = "", h2Count: int 4..8 | null = null, allowH3: bool = true, targetWords: int 500..3000 = 1200}`; `ArticleCreate.style` (default object), `ArticleDetail.style`; `PUT /writing/articles/{id}/style` → `ArticleDetail`.
- `style.py`: `style_lines(style) -> str` (lines added to the request data; tone description read from `tones.md` sections `## <tone>`), `shape_findings(outline: dict, style: dict) -> list[dict]` with ruleIds `ST-01` (H2 count differs), `ST-02` (H3 present while off), `ST-03` (sum of section targetWords off by more than 15%), level `B`; OutlineService adds them to every report before the fix loop and when saving.
- Web form: warn when a chosen h2Count gives under 120 words per H2; under the tone note show "Yêu cầu trái quy tắc sẽ bị bỏ qua".
- API (core): `OL-16` level becomes `W` when competitor counts exist (`outline/brief.rules.ts` and its spec).
- Tests: each ST rule passes and fails once; style defaults round-trip; tone note with `<` is escaped in the prompt data; changing style does not clear the saved outline.

- [ ] Step 1: failing tests → Step 2: implement → Step 3: web controls (select tone, textarea note, H2 select, H3 checkbox, length select + custom number) → Step 4: all suites → Step 5: commit `feat(writer): tone and outline shape options`.

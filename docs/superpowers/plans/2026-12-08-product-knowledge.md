# Product Knowledge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** the article writer takes product facts from cleaned internal documents instead of the crawled catalog.

**Architecture:** the documents are distilled once, by hand, into markdown files in a gitignored folder. A small loader picks the files whose keyword line matches the article and returns them in the shape writing v2 already uses for catalog references (`[{name, text}]` plus `catalog_text`).

**Tech Stack:** Python FastAPI (`apps/writer`, pytest), zod (`packages/shared`), Next.js (`apps/web`).

**Spec:** `docs/superpowers/specs/2026-12-08-product-knowledge-design.md` (Vietnamese). It amends `2026-12-08-writing-architecture-v2-design.md`.

**Order against writing v2:** Task 1 and Task 2 can run now (new files only). Task 3 starts only after v2 Tasks 3, 4 and 5 are merged into `feat/writing-v2`, because it edits their files. v2 is being built in `E:/tool.wt/v2-*`; do not touch those worktrees.

## Global Constraints

- Never in a clean file: prices, discounts, deposits, mould and printing-plate fees, shipping fees, minimum order quantities, quantity tolerance, bank accounts, phone numbers, addresses, personal names, internal links, sales process and sales tactics, company rules.
- Source documents and clean files are never committed. Specs, plans, tests and code contain no value copied from the sensitive parts.
- Clean files live in `apps/writer/data/knowledge/` (already gitignored); first line `Từ khóa: <cụm>, <cụm>, ...`.
- Keyword research and competitor research keep using the catalog.
- No new dependency. UI text in Vietnamese with full diacritics.
- Commits: repo git identity, no AI attribution trailer.

## Review Focus

- A file saved by Notepad with a BOM is still selected; a file in another encoding is skipped without breaking the article (Task 2).
- A keyword typed without accents ("bang dinh") selects the same file as "băng dính" (Task 2).
- A short phrase matches whole words only: `pe` must not select on "open" or "paper" (Task 2).
- A file with no `Từ khóa:` line (a stray note in the folder) is never sent to the AI (Task 2).
- On a machine without the folder, outline and draft still generate and the user is told (Tasks 2, 3).

---

### Task 1: clean knowledge files (content, no commit)

**Files:**
- Create (gitignored): `apps/writer/data/knowledge/{hop-carton,in-an,bang-dinh,mang-pe,xop,khay,tui-giay}.md`
- Source: `E:/Load/drive-download-20261208T074703Z-1-001` (the four `.pptx` and the 100-questions `.docx`; not the company-rules folder)

**Interfaces:** produces the file format read by Task 2: line 1 `Từ khóa: ...` (multi-word phrases where a single word would be ambiguous), then markdown.

- [ ] **Step 1:** extract slide and document text and look at the embedded images, working in the session scratchpad, not in the repo.
- [ ] **Step 2:** write one file per group: product knowledge and specs, then common customer questions with their technical explanation. Mark facts read from an image `(từ ảnh)`; mark contradictions or unclear statements `(cần kiểm: ...)`. Add no knowledge that is not in the documents.
- [ ] **Step 3: verify** no sensitive content: `grep -nEi "[0-9]{1,3}([.,][0-9]{3})+ ?(đ|đồng|vnđ)|[0-9]+ ?(k|tr)\b|\b0[0-9]{8,10}\b|[0-9]{12,}|https?://|chiết khấu|cọc|stk|giá|ship" apps/writer/data/knowledge/*.md` prints nothing. Then read every file once against the Global Constraints list (the pattern cannot catch names, addresses or order quantities).
- [ ] **Step 4:** `git status --short` shows nothing under `apps/writer/data/`.
- [ ] **Step 5:** give the user the file links and the list of `(cần kiểm)` items. The files count as approved only when the user says so.

### Task 2: loader

**Files:**
- Create: `apps/writer/writer/knowledge.py`, `apps/writer/tests/test_knowledge.py`

**Interfaces:**
- Produces `load_knowledge(directory: str, keywords: list[str]) -> list[dict]`: `[{"name": <file stem>, "text": <content without the keyword line>}]`, sorted by name.
- Produces `MAX_CHARS = 12000`: total length of all `text`; the overflowing one is cut, later ones dropped.

- [ ] **Step 1: write the failing tests**

```python
from writer.knowledge import MAX_CHARS, load_knowledge


def put(tmp_path, name, text, encoding="utf-8"):
    (tmp_path / f"{name}.md").write_text(text, encoding=encoding)


def names(tmp_path, *keywords):
    return [r["name"] for r in load_knowledge(str(tmp_path), list(keywords))]


def test_selects_by_keyword_line(tmp_path):
    put(tmp_path, "bang-dinh", "Từ khóa: băng dính, băng keo\nMàng dày 60 mic")
    put(tmp_path, "tui-giay", "Từ khóa: túi giấy\nGiấy kraft")
    assert load_knowledge(str(tmp_path), ["Băng keo đóng hàng"]) == [{"name": "bang-dinh", "text": "Màng dày 60 mic"}]
    assert names(tmp_path, "thùng", "túi giấy kraft") == ["tui-giay"]
    assert names(tmp_path, "bang dinh trong") == ["bang-dinh"]
    assert names(tmp_path, "xốp nổ") == []


def test_whole_words_only(tmp_path):
    put(tmp_path, "mang-pe", "Từ khóa: pe\nnội dung")
    assert names(tmp_path, "open paper") == []
    assert names(tmp_path, "màng PE") == ["mang-pe"]


def test_ignores_files_it_cannot_use(tmp_path):
    put(tmp_path, "ghi-chu", "hộp carton: nhớ hỏi lại")
    put(tmp_path, "bom", "Từ khóa: hộp carton\nA", "utf-8-sig")
    put(tmp_path, "utf16", "Từ khóa: hộp carton\nB", "utf-16")
    assert names(tmp_path, "hộp carton") == ["bom"]


def test_missing_folder(tmp_path):
    assert load_knowledge(str(tmp_path / "none"), ["hộp carton"]) == []


def test_total_length_capped(tmp_path):
    put(tmp_path, "a", "Từ khóa: hộp\n" + "x" * MAX_CHARS)
    put(tmp_path, "b", "Từ khóa: hộp\ny")
    assert names(tmp_path, "hộp") == ["a"]
```

- [ ] **Step 2: run** `cd apps/writer && uv run pytest tests/test_knowledge.py -q`: FAIL, no module `writer.knowledge`.
- [ ] **Step 3: implement** `load_knowledge`. Compare after casefold and accent removal (NFD, and `đ` → `d`, which NFD does not split). Read with `utf-8-sig`; skip a file on `UnicodeDecodeError`.
- [ ] **Step 4: run** the same command: PASS.
- [ ] **Step 5: commit** `feat(writer): load product knowledge files for an article` (include the spec and this plan).

### Task 3: use the knowledge when writing (after v2 Tasks 3, 4, 5)

**Files:**
- Modify: `apps/writer/writer/{config,brief,sources,be_client,outline_service,models}.py`, `apps/writer/.env.example`, `apps/writer/README.md`, `packages/shared/src/writing.schema.ts`, `apps/web/src/app/writing/[id]/_components/brief-card.tsx`
- Test: `apps/writer/tests/test_brief.py`, `test_outline.py`, `conftest.py`, `fakes.py`

**Interfaces:**
- Consumes `load_knowledge` (Task 2); v2's `build_brief(...) -> (brief, references [{name, text}], catalog_text)`. Read its current signature in `brief.py`; pass the settings value in the same way the other dependencies are passed.
- Produces `Settings.knowledge_dir: str = "./data/knowledge"` (env `KNOWLEDGE_DIR`); `OutlineBrief.references: list[str] = []` (zod: `references: z.array(z.string()).default([])`), the selected file names.
- `references` of `build_brief` = `load_knowledge(knowledge_dir, [focus_keyword, *secondary])`; `catalog_text` = their texts joined by newline.

- [ ] **Step 1: write the failing tests.** The `settings` fixture sets `knowledge_dir=str(tmp_path / "knowledge")`.
  - `test_brief_uses_knowledge_not_catalog`: with one matching file, `brief["references"] == ["hop-carton"]`, its text is in `catalog_text`, and a `FakeBe.products` that raises is never called.
  - `test_brief_without_knowledge`: no folder → `references == []`, `catalog_text == ""`.
  - `test_outline_says_when_no_document`: no folder → the outline stream has a `status` event with message `Chưa có tài liệu sản phẩm cho từ khóa này` and still ends with `done`.
  - Delete v2's catalog ranking test (`test_catalog_ranked_and_capped_at_12`) and the code it covers.
- [ ] **Step 2: run** `cd apps/writer && uv run pytest -q`: the new tests FAIL.
- [ ] **Step 3: implement.** Remove `BeClient.products` and its test if nothing else calls it. Change the status `Đang đọc catalog` to `Đang đọc tài liệu sản phẩm`. In the brief card, show `references` as "Tài liệu tham khảo" in place of the catalog product list. Document `KNOWLEDGE_DIR` and the first-line format in the README.
- [ ] **Step 4: run** `npm run build:shared && npm test -w @seo/shared && cd apps/writer && uv run pytest -q && cd ../.. && npm test -w @seo/web && npx tsc --noEmit -p apps/web && npm run lint -w @seo/web`: PASS.
- [ ] **Step 5:** with the real files in place, create one article for a carton-box keyword in the running app; the brief card lists the file, and the draft contains no price or sales term.
- [ ] **Step 6: commit** `feat(writer): write from product documents instead of the catalog`

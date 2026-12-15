# Auto-fix Pipeline Implementation Plan

> **For agentic workers (Codex or Claude):** Làm lần lượt từng task theo thứ tự. Mỗi task: viết test trước, chạy để thấy test FAIL, viết code, chạy lại để thấy PASS. Các bước dùng checkbox (`- [ ]`). Không commit trừ khi người dùng yêu cầu. Commit message không gắn tag AI.

**Goal:** Luật dùng để AI tự sửa dàn ý và bài viết. Người dùng chỉ còn thấy lỗi chặn, `[CẦN BỔ SUNG]` (bấm vào, dán thông tin, AI điền), thông số cần kiểm, và một dòng "AI đã tự sửa N chỗ".

**Architecture:**

- Luật mới (OL-28, WR-80, WR-81) nằm trong bộ RULE của Nest (`apps/api/src/core/rules`).
- Vòng tự sửa nằm trong writer Python:
  - `OutlineService.generate` thêm một lượt `outline-fix`;
  - `DraftService._refine` nhận các finding W làm việc phải sửa.
- Giao diện trong `apps/web/src/app/writing/[id]`.

**Tech Stack:**

- NestJS và TypeScript (Jest);
- Python 3.13 và FastAPI (pytest, `uv`);
- Next.js 16 và React 19 (Vitest);
- Zod (`packages/shared`).

**Spec:** `docs/superpowers/specs/2026-12-15-auto-fix-pipeline-design.md` (đọc trước khi làm).

## Bối cảnh bắt buộc đọc

- `E:\tool\CLAUDE.md`, nhất là các mục "Quy tắc bắt buộc với AI" và "Quy ước sửa kết quả AI".
- Thư mục làm việc đang có thay đổi **chưa commit** của các phiên trước (luật giọng WR-74 đến WR-78, `voice_cleanup.py`, gợi ý link tự động, prompt `writer.md` đã gọt). Xây tiếp trên trạng thái đó; không revert file nào. Nên nhờ người dùng commit trước khi bắt đầu.
- Windows: luôn chạy pytest với `--basetemp`, vì thư mục tạm mặc định lỗi quyền:
  `cd apps/writer && uv run pytest -q -p no:cacheprovider --basetemp="$TEMP/pt-autofix"`.
- Giữ kết thúc dòng LF. Nếu ghi file bằng Python trên Windows, dùng `newline="\n"`.

## Global Constraints

- Mỗi bước (dàn ý, bài viết) tối đa **một** lượt AI tự sửa. Không vòng lặp.
- Bản AI gốc luôn được lưu thành phiên bản trước bản tự sửa.
- Giữ nguyên các bộ chặn an toàn:
  - `apply_edits` (`writer/refine.py`) bỏ sửa thêm số, cam kết hoặc xóa `[CẦN BỔ SUNG]`;
  - `_new_blockers` và `assess` trong `DraftService.generate` giữ bản trước khi bản sửa sinh lỗi mới.
- Không đổi mức hay hành vi của G-01, WR-60, WR-61, WR-29, WR-21, G-20.
- Danh sách cụm, khoảng số và từ hứa để trong `phrases.vi.json` hoặc `apps/writer/prompts/*.json`, không viết cứng rải rác.
- Không thêm thư viện. Không gọi LLM thật trong test.
- Message luật và chữ trên giao diện viết bằng tiếng Việt, giọng như các luật hiện có.

## Review Focus

1. **Lượt tự sửa làm hỏng bài:** `outline-fix` hoặc `refine` trả về bản có lỗi H mới thì phải giữ bản trước. Test ở Task 3 và Task 4.
2. **`[CẦN BỔ SUNG]` giống nhau ở nhiều mục:** lệnh "Điền luôn" phải chạy từng chỗ, mỗi chỗ một đề xuất, không thay hàng loạt bằng chuỗi. Test ở Task 7.
3. **Facts đã có dòng giống hệt:** không ghi trùng. Facts gần 2.000 ký tự (giới hạn của `ArticleFactsSchema`): báo lỗi rõ ràng, không cắt bớt. Test ở Task 7.
4. **Chỗ trống nằm trong bảng hoặc gạch đầu dòng:** câu gửi cho AI là đúng dòng đó. Test ở Task 7.
5. **Bài không có finding tự sửa được:** không gọi thêm lượt AI nào, không đổi số phiên bản. Test ở Task 3 và Task 4.

---

### Task 1: Dữ liệu nguồn và bảng thay chính tả

**Files:**
- Modify: `apps/writer/data/knowledge/xop.md`, và các file `*.md` khác trong thư mục nếu tìm thấy sai.
- Modify: `apps/writer/prompts/voice-replacements.json`
- Test: `apps/writer/tests/test_voice_cleanup.py`

- [ ] **Step 1: Sửa `xop.md` dòng 9**

"Bóng khí có đường kính 60 cm." đổi thành "Cuộn bóng khí có khổ rộng 20–150 cm (gồm khổ 60 cm)." theo catalog (collection Mongo `products`, sản phẩm "Cuộn bóng khí (Màng xốp hơi)", thuộc tính "Khổ rộng").

- [ ] **Step 2: Rà các file knowledge còn lại**

Đối chiếu từng con số với catalog: đọc `products` qua `writer.config.Settings` và `pymongo` trong một script tạm (không commit). Ghi các chỗ sửa vào báo cáo cuối. Không chắc thì để nguyên và ghi vào báo cáo.

- [ ] **Step 3: Test chính tả**

```python
def test_common_misspellings_are_fixed():
    assert clean_voice("Địa chỉ bán màng PE uy tin, giá tốt")[0] == "Địa chỉ bán màng PE uy tín, giá tốt"
    assert clean_voice("Hàng chuẩn chát lượng")[0] == "Hàng chuẩn chất lượng"
```

Chạy, thấy FAIL.

- [ ] **Step 4: Thêm dòng vào `voice-replacements.json`, nhãn `chính tả`**

Ít nhất các cặp sau, mỗi pattern có `\b` hai đầu:

- `uy tin` → `uy tín`
- `chát lượng` → `chất lượng`
- `chất luợng` → `chất lượng`
- `giá rẽ` → `giá rẻ`
- `bảo hảnh` → `bảo hành`
- `kích thướt` → `kích thước`

Chạy test, thấy PASS. Chạy toàn bộ pytest của writer, thấy PASS.

---

### Task 2: Luật mới OL-28, WR-80, WR-81 (API)

**Files:**
- Modify: `apps/api/src/core/rules/outline/outline.rules.ts` (thêm OL-28)
- Modify: `apps/api/src/core/rules/article/voice.rules.ts` (thêm WR-80, WR-81)
- Modify: `apps/api/src/core/rules/config/phrases.vi.json`, `apps/api/src/core/rules/config/rule-config.ts`
- Modify: `apps/api/src/core/rules/management/rule-registry.ts`
- Test: `apps/api/src/core/rules/outline/outline.rules.spec.ts`, `apps/api/src/core/rules/article/voice.rules.spec.ts`

**Produces:** các ruleId `OL-28`, `WR-80`, `WR-81`, tất cả mức `W`, đều có `quote`.

**Quyết định cố định:**

Khóa mới trong `phrases.vi.json`:

- `promiseWords` (list): `kích thước`, `cỡ`, `size`, `bảng`, `giá`, `báo giá`, `chi phí`, `địa chỉ`, `ở đâu`, `top`, `thông số`, `quy cách`.
- `plausibleRanges`: mảng object `{ "subject": string, "unit": string, "min": number, "max": number }`. Vì `fileSchema` hiện chỉ có list chuỗi, thêm một schema riêng `z.array(z.object({...}))` cho khóa này. Giá trị ban đầu:
  - `{"subject":"bóng khí","unit":"cm","min":0.3,"max":3}`
  - `{"subject":"màng PE","unit":"micron","min":8,"max":50}`
  - `{"subject":"băng keo","unit":"micron","min":30,"max":80}`
  - `{"subject":"lớp","unit":"lớp","min":2,"max":7}` (áp cho câu nói về thùng hoặc hộp carton)

**OL-28:**

- Với mỗi section, lấy `heading` đã bỏ dấu và viết thường (`deaccent`).
- Nếu heading chứa một `promiseWords` `w` (đã bỏ dấu), **và** một phần tử trong `section.needsData` (đã bỏ dấu) cũng chứa `w`, thì báo.
- Mỗi section tối đa một finding. Quote là heading.
- Message: `Heading hứa "${w}" nhưng mục này thiếu dữ liệu đó; đổi heading sang câu hỏi trả lời được`.

**WR-80:**

- Với mỗi câu (`sentences` trên `prose(fullText)`), tìm số kèm đơn vị: regex `(\d+(?:[.,]\d+)?)\s*(cm|mm|micron|µm|lớp)` (Unicode, không phân biệt hoa thường).
- Nếu câu chứa `subject` của một range có cùng unit (đổi `µm` thành `micron`) và số nằm ngoài `[min, max]` thì báo.
- Quote là câu (tối đa 20 từ). Message: `Số liệu vô lý: ${số} ${unit} cho ${subject}`.

**WR-81:**

- Câu bắt đầu bằng từ khóa chính (`findPhrase` tại vị trí 0, so trên chữ thường NFC), theo sau là ` là `.
- Lấy 12 từ sau "là". Nếu ít nhất 70% số từ của từ khóa chính có trong 12 từ đó, **và** câu không có chữ số, thì báo.
- Quote là câu. Message: `Định nghĩa vòng tròn: câu chỉ nhắc lại các chữ của từ khóa`.

- [ ] **Step 1: Viết test**

Theo khuôn `cases` sẵn có của từng file spec. Mỗi luật một ca báo và một ca không báo, thêm các ca dưới đây:

- OL-28 báo: section `{ heading: 'Kích thước hộp xé mở nhanh phổ biến', needsData: ['bảng kích thước hộp xé mở nhanh'] }`.
- OL-28 không báo: cùng heading nhưng `needsData: []`; và heading 'Cách chọn hộp' kèm `needsData: ['giá']`.
- WR-80 báo: `'Xốp nổ có bóng khí đường kính 60 cm.'`.
- WR-80 không báo: `'Cuộn bóng khí khổ 60 cm.'` (không có subject "bóng khí" đi cùng "đường kính"? Câu này vẫn chứa "bóng khí" nên sẽ báo nhầm). Vì vậy dùng `'Bóng khí đường kính 1 cm.'` cho ca không báo.

  Thêm điều kiện: với subject `bóng khí`, chỉ xét khi câu có chữ "đường kính". Ghi điều kiện này vào range bằng field tùy chọn `"requires": "đường kính"`.
- WR-81 báo: focus `túi giấy đựng quà Tết`, câu `'Túi giấy đựng quà Tết là túi làm từ giấy, dùng để đựng quà Tết.'`.
- WR-81 không báo: `'Túi giấy đựng quà Tết là loại túi Kraft hoặc Ivory 250 gsm có quai.'` (có số).

- [ ] **Step 2: Chạy và xác nhận thất bại**

`cd apps/api && npx jest src/core/rules`, các ca mới FAIL.

- [ ] **Step 3: Viết ba luật, thêm vào registry**

Tiêu đề registry:

- OL-28: "Heading không hứa dữ liệu không có"
- WR-80: "Số liệu nằm trong khoảng hợp lý"
- WR-81: "Không định nghĩa vòng tròn"

Mô tả bắt đầu bằng "Chỉ cảnh báo, AI tự sửa:".

- [ ] **Step 4: Chạy lại**

`npx jest src/core/rules && npx tsc -p tsconfig.build.json --noEmit`, PASS và 0 lỗi kiểu.

---

### Task 3: Dàn ý tự sửa, khung đa dạng, chính tả dàn ý (writer)

**Files:**
- Modify: `apps/writer/writer/outline_service.py` (`generate`, `_question`, thêm hằng `AUTO_FIX_OUTLINE`)
- Modify: `apps/writer/prompts/task-outline.md`
- Test: `apps/writer/tests/test_outline.py`

**Interfaces:**
- Produces:
  - `auto_fixable(report: dict, rule_ids: set[str]) -> list[dict]` trong `outline_service.py`: trả các finding H của `fixable(report)` cộng các finding W có `ruleId` thuộc `rule_ids`.
  - `auto_fixed(before: dict, after: dict) -> dict` trong một module mới `writer/autofix.py`: trả `{"count": int, "ruleIds": list[str]}`. `count` là số cặp (ruleId, quote) có trong `before["findings"]` mà không có trong `after["findings"]`.

**Quyết định cố định:**

- Trong `generate`, sau khi có `report = self._check(...)`:
  1. Lưu bản AI gốc (như hiện tại, ghi chú "AI lập dàn ý").
  2. `problems = auto_fixable(report, AUTO_FIX_OUTLINE)`, với `AUTO_FIX_OUTLINE = {"OL-28"}`.
  3. Nếu `problems` khác rỗng: emit status "AI đang tự sửa dàn ý"; gọi `self.llm.json_call("outline-fix", load_prompt("planner", task="outline-fix"), cached, question + tagged("du_lieu", json dàn ý) + tagged("loi", findings_text(problems)), Outline, MAX_TOKENS)`. Làm giống `prepare_topic` (khoảng dòng 630), dùng lại helper nếu tách được.
  4. Dựng lại `doc` (`self._doc(...)` cộng `_plan_outline_links` giữ link cũ), chấm lại.
  5. Nếu lần chấm mới có thêm finding H so với `report` thì giữ bản gốc. Ngược lại lưu bản mới, ghi chú `f"AI tự sửa dàn ý: {n} lỗi"`, và đặt `doc["autoFixed"] = auto_fixed(report, new_report)` trước khi lưu.
  6. `LlmError` ở lượt sửa thì giữ bản gốc, emit status "Không tự sửa được dàn ý, giữ bản AI lập".
- **Khung đa dạng:** `_question` thêm khối `tagged("du_lieu", "Khung các bài gần đây cùng nhóm (đừng lặp thứ tự khung):\n" + ...)`.
  - Lấy tối đa 3 bài khác `article["id"]`, cùng `group_id`, có `outline_version_id`, mới nhất trước (`self.store.list_articles(None, None)` đã sắp theo `updated_at` giảm dần).
  - Mỗi bài một dòng: các heading H2 nối bằng " → ".
  - Không có bài nào thì bỏ khối.
- **Chính tả dàn ý:** trong `_doc` (hoặc ngay sau khi nhận `answer`), áp `clean_voice(x, keep=[focus])[0]` lên mỗi `titles[i]`, `meta` và `sections[i].heading`. Không áp lên `secondary` hay `terms`.
- **`task-outline.md`:** thêm hai dòng.
  - "Mỗi heading phải trả lời được bằng dữ liệu đang có (<tham_khao>, <evidence>, thông tin Hupuna). Nếu điều heading hứa (bảng kích thước, giá, địa chỉ, top…) không có trong dữ liệu, đổi heading sang câu hỏi trả lời được; không đặt heading rồi để trống bằng [CẦN BỔ SUNG]."
  - "Chọn khung theo ý định và dữ liệu của bài này; không lặp thứ tự khung của các bài gần đây nếu được gửi kèm."

- [ ] **Step 1: Viết test trong `test_outline.py`**, dùng `create`, `generate`, `outline`, `section` và `be.outline_reports` từ `fakes.py`.

```python
def test_outline_auto_fixes_ol28_once_and_keeps_both_versions(client, llm, be, store):
    a = create(client)
    be.outline_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": "OL-28", "level": "W", "message": "hứa", "quote": "Kích thước phổ biến"}]},
        {"ruleSetVersion": "v1", "passed": True, "findings": []},
    ]
    llm.answers = [outline("Kích thước phổ biến"), outline("Chọn cỡ theo hàng")]
    got = generate(client, a["id"])
    assert any(n == "status" and "tự sửa dàn ý" in d["message"] for n, d in got)
    versions = store.list_versions(a["id"])
    assert [v["note"] for v in versions][:2] == ["AI tự sửa dàn ý: 1 lỗi", "AI lập dàn ý"]
    doc = got[-1][1]["detail"]["outline"]
    assert doc["outline"]["sections"][0]["heading"] == "Chọn cỡ theo hàng"
    assert doc["autoFixed"]["count"] == 1

def test_no_auto_fix_call_when_nothing_to_fix(client, llm, be, store):
    a = create(client)
    llm.answers = [outline("Một")]
    generate(client, a["id"])
    assert [t for t, *_ in llm.asked].count("outline-fix") == 0
    assert len(store.list_versions(a["id"])) == 1

def test_a_fix_that_adds_a_blocker_keeps_the_original(client, llm, be, store):
    a = create(client)
    be.outline_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [{"ruleId": "OL-28", "level": "W", "message": "x", "quote": "Giá"}]},
        {"ruleSetVersion": "v1", "passed": False, "findings": [{"ruleId": "OL-01", "level": "H", "message": "y"}]},
    ]
    llm.answers = [outline("Giá"), outline("Mới")]
    got = generate(client, a["id"])
    assert got[-1][1]["detail"]["outline"]["outline"]["sections"][0]["heading"] == "Giá"

def test_recent_frames_of_the_same_group_are_sent(client, llm, be, store):
    first = create(client); llm.answers = [outline("Là gì", "So sánh")]; generate(client, first["id"])
    second = create(client); llm.answers = [outline("Khác")]; generate(client, second["id"])
    assert "Là gì → So sánh" in llm.asked[-1][1]

def test_outline_headings_get_spelling_fixes(client, llm, be, store):
    a = create(client); llm.answers = [outline("Địa chỉ uy tin")]
    doc = generate(client, a["id"])[-1][1]["detail"]["outline"]
    assert doc["outline"]["sections"][0]["heading"] == "Địa chỉ uy tín"
```

Chỉnh cho khớp tên helper thật trong file. Nếu `outline()` cần nhiều heading để qua luật thì dùng hai heading.

- [ ] **Step 2: Chạy, thấy FAIL**

`uv run pytest ... tests/test_outline.py`.

- [ ] **Step 3: Viết code như phần "Quyết định cố định"**

- [ ] **Step 4: Chạy toàn bộ pytest của writer, thấy PASS**

Test cũ đếm số phiên bản hoặc ghi chú dàn ý chỉ được sửa nếu hành vi mới là đúng. Ghi lại trong báo cáo.

---

### Task 4: Bài viết tự sửa qua lượt biên tập (writer)

**Files:**
- Modify: `apps/writer/writer/draft_service.py` (`_refine`, `generate`)
- Modify: `apps/writer/writer/models.py` (`ReviewEdits.edits` max length nếu có giới hạn), `apps/writer/writer/refine.py` (nếu có trần 12 sửa)
- Modify: `apps/writer/prompts/task-refine.md`
- Test: `apps/writer/tests/test_draft.py`, `apps/writer/tests/test_refine.py`

**Interfaces:**
- Consumes: `auto_fixed` (Task 3, `writer/autofix.py`); `findings_text` từ `outline_service`.
- Produces:
  - `AUTO_FIX_DRAFT: set[str]` trong `draft_service.py` = {"WR-08", "WR-10", "WR-14", "WR-34", "WR-35", "WR-41", "WR-44", "WR-45", "WR-48", "WR-65", "WR-73", "WR-74", "WR-75", "WR-76", "WR-77", "WR-78", "WR-80", "WR-81"}.
  - `_refine(article, doc, parts, cached, findings: list[dict] = ())`.

**Quyết định cố định:**

- Trong `generate`, gọi `self._refine(..., findings=[f for f in report["findings"] if f["level"] == "W" and f["ruleId"] in AUTO_FIX_DRAFT])`.
  - WR-65 và WR-77 không có quote ở mức câu (WR-77 có quote là heading) nên vẫn gửi; prompt nói rõ cách sửa từng loại.
  - Nếu `self.refine` là False thì không đổi hành vi hiện tại.
- Trong `_refine`: nếu `findings` khác rỗng thì nối thêm `tagged("loi", findings_text(findings))` vào `data`.
- Trần số sửa: 12 thành 20, cả trong prompt lẫn trong schema hoặc code nếu có.
- Sau khi lưu bản biên tập (`applied` khác rỗng), đặt `revised["autoFixed"] = auto_fixed(report_before, checked)` **trước** `_save`. `report_before` là report ngay sau khi viết.
- **`task-refine.md`:**
  - Mục 1 `lap_y`: thêm "kể cả lặp ý trong cùng một mục (hai đoạn nói cùng một điều bằng chữ khác)".
  - Thêm đoạn: "Nếu có `<loi>`: sửa đúng các lỗi đó trước, sau đó mới tới việc khác. Với WR-80 (số vô lý), thay cả câu chứa số bằng câu giữ ý, số đổi thành [CẦN BỔ SUNG: <thông số>]. Với WR-81 (định nghĩa vòng tròn), viết lại câu định nghĩa nêu cấu tạo hoặc công dụng cụ thể có trong bài, hoặc xóa câu. Với WR-65 (từ khóa dày), thay bớt từ khóa chính bằng tên ngắn ('túi', 'hộp', 'loại này'), giữ lần ở mở bài và đoạn kết. Với WR-77 (nhịp đều, trích là heading của mục), tách hoặc rút một vài câu trong mục đó. Lỗi khác: sửa đúng câu được trích."
  - Kind dùng cho các sửa này là `giong_van`, trừ `lap_y` và `dai_dong`.
  - Lưu ý: ngoại lệ WR-80 cho phép thêm `[CẦN BỔ SUNG]`. Đảm bảo `apply_edits` không bỏ sửa đó: nếu nó chặn mọi sửa thêm `[CẦN BỔ SUNG]`, cho phép khi replacement **không có số mới**.

- [ ] **Step 1: Viết test**

```python
def test_w_findings_reach_the_refine_pass(client, llm, store, be):
    article = ready(client, llm, store)
    be.article_reports = [
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": "WR-76", "level": "W", "message": "đuôi treo", "quote": "Hộp dày 3 lớp."},
            {"ruleId": "WR-69", "level": "W", "message": "ít link"}]},
        {"ruleSetVersion": "v1", "passed": True, "findings": [
            {"ruleId": "WR-69", "level": "W", "message": "ít link"}]},
    ]
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": [edit()]}]
    _, drafts = run_refine(llm, store, be, article)
    refine_prompt = next(u for t, u, _ in llm.asked if t == "refine")
    assert "<loi>" in refine_prompt and "WR-76" in refine_prompt and "WR-69" not in refine_prompt
    content = store.get_version(drafts[0]["id"])["content"]
    assert content["autoFixed"]["count"] == 1 and content["autoFixed"]["ruleIds"] == ["WR-76"]

def test_no_findings_means_no_loi_block(client, llm, store, be):
    article = ready(client, llm, store)
    llm.streams = [[REPEATED], ["Hai."], ["Mở."]]
    llm.answers = [{"edits": []}]
    run_refine(llm, store, be, article)
    assert "<loi>" not in next(u for t, u, _ in llm.asked if t == "refine")
```

Trong `test_refine.py`, thêm ca: sửa kind `giong_van` thay một câu có "đường kính 60 cm" bằng câu có `[CẦN BỔ SUNG: đường kính bóng khí]` (không có số) thì được áp dụng.

- [ ] **Step 2: Chạy, thấy FAIL**

- [ ] **Step 3: Viết code và sửa prompt**

- [ ] **Step 4: Chạy toàn bộ pytest của writer, thấy PASS**

---

### Task 5: Bỏ câu dẫn link khi viết, sửa prompt FAQ (writer)

**Files:**
- Modify: `apps/writer/writer/draft_service.py` (`section_packet`: bỏ biến `destinations` và dòng "Trang đích đã chọn cho mục này")
- Modify: `apps/writer/prompts/task-section.md` (bỏ đoạn bắt đầu bằng "Viết văn bản thuần. Không chèn URL…" về trang đích, và đoạn ví dụ "cách đo kích thước thùng carton". Giữ một câu: "Viết văn bản thuần, không chèn URL, HTML hay Markdown liên kết.")
- Modify: `apps/writer/prompts/task-faq.md`
- Test: `apps/writer/tests/test_prompt_contract.py` (test `test_section_packet_uses_only_frozen_evidence_and_destinations_for_its_section` và test ở `test_outline.py` có assert "Liên kết nội bộ — …" trong packet)

**Quyết định cố định:**

- Link vẫn được lập ở dàn ý (`linkTargets`) và gợi ý sau khi viết; chỉ bỏ việc bắt AI viết câu dẫn tới trang đích.
- `task-faq.md`: thay câu "Nếu thiếu thông tin kỹ thuật, nói rõ chưa đủ căn cứ để kết luận" bằng: "Không bao giờ viết 'chưa đủ căn cứ', 'dữ liệu chưa đủ', 'cần xác minh'. Nếu không kết luận được cho mọi trường hợp, trả lời phần chắc chắn và nêu điều kiện chọn (khi nào chọn loại nào)." Thêm: "Không mở câu trả lời bằng định nghĩa lặp lại chữ của từ khóa."

- [ ] **Step 1: Sửa test để thể hiện hành vi mới**

Packet **không** chứa "Trang đích đã chọn" hay tên trang đích. Prompt FAQ không chứa "chưa đủ căn cứ để kết luận" và có "Không bao giờ viết". Chạy, thấy FAIL.

- [ ] **Step 2: Sửa code và prompt, chạy toàn bộ pytest của writer, thấy PASS**

---

### Task 6: Cột kiểm tra chỉ hiện việc người dùng phải làm (web)

**Files:**
- Modify: `apps/web/src/app/writing/[id]/_components/rule-panel.tsx`
- Modify: nơi render `RulePanel` cho bài viết (`draft-editor.tsx`) và dàn ý (`outline-editor.tsx`) để truyền `autoFixed`
- Modify: `packages/shared/src/writing.schema.ts`: thêm `autoFixed: z.object({ count: z.number().int(), ruleIds: z.array(z.string()) }).optional()` vào `DraftDocSchema` và vào schema doc dàn ý (`OutlineDocSchema` hoặc tương đương trong `rules.schema.ts`); sau đó `npm run build -w @seo/shared`
- Modify: `apps/writer/writer/models.py` nếu DraftDoc hoặc OutlineDoc validate field (thêm `auto_fixed: dict | None = None`, alias camelCase)
- Test: `apps/web/src/app/writing/[id]/_components/rule-panel.test.tsx` (mới, theo khuôn `variant-compare.test.tsx`)

**Quyết định cố định:**

- Hiện mặc định, theo thứ tự:
  1. Lỗi chặn (H và B) còn lại, như hiện tại.
  2. Dòng `AI đã tự sửa ${count} chỗ` nếu `count > 0`, là nút mở danh sách `ruleIds` kèm tiêu đề luật. Lấy tiêu đề từ registry nếu web đã có; nếu chưa thì hiện ruleId.
  3. Mục đóng sẵn `Gợi ý thêm (${m})` chứa các W còn lại. Màu trung tính, không dùng màu đỏ hoặc cam, và không đếm vào các con số cần làm.
- Số `[CẦN BỔ SUNG]` và câu tô vàng vẫn hiện như hiện tại (`draft-editor.tsx` khoảng dòng 863).

- [ ] **Step 1: Viết test**

- Có 1 H và 3 W kèm `autoFixed.count = 4`: thấy lỗi H; thấy "AI đã tự sửa 4 chỗ"; thấy "Gợi ý thêm (3)" và mục này đóng sẵn (không thấy message của W).
- Không có `autoFixed`: không có dòng "AI đã tự sửa".

Chạy `cd apps/web && npx vitest run src/app/writing`, thấy FAIL.

- [ ] **Step 2: Viết code, chạy lại vitest và `npx tsc --noEmit -p .`, thấy PASS**

---

### Task 7: Bấm `[CẦN BỔ SUNG]`, dán thông tin, AI điền (writer và web)

**Files:**
- Modify: `apps/writer/writer/models.py` (`DraftAiEdit.action`: thêm `"fill"`; validator: `fill` cần `instruction`)
- Modify: `apps/writer/writer/edit_service.py` (`ai_edit`: nhánh `fill`)
- Create: `apps/writer/prompts/task-fill.md`
- Modify: `packages/shared/src/writing.schema.ts` (enum action phía web nếu có)
- Modify: `apps/web/src/app/writing/[id]/_components/draft-section.tsx` (ô nhập tại chỗ thay `window.prompt`)
- Modify: `apps/web/src/app/writing/[id]/_components/draft-editor.tsx` (`fillMissing`)
- Create: `apps/web/src/app/writing/[id]/_utils/fill.ts` (hàm thuần)
- Test: `apps/writer/tests/test_edit.py`, `apps/web/src/app/writing/[id]/_utils/fill.test.ts`, `apps/web/src/app/writing/[id]/_components/draft-section.test.tsx` (mới)

**Interfaces (web, `fill.ts`):**
- `sentenceAround(text: string, quote: string): string`: câu chứa `quote`. Ranh giới là `.!?` cộng khoảng trắng, hoặc xuống dòng; trong bảng hay gạch đầu dòng thì là cả dòng đó. Trả `quote` nếu không tìm được.
- `factLine(placeholder: string, info: string): string`: trả `- <nội dung trong ngoặc sau "CẦN BỔ SUNG:">: <info đã trim>`.
- `appendFact(facts: string, line: string): string | null`: nối `line` vào cuối (cách một dòng), không thêm nếu đã có dòng giống hệt. Trả `null` nếu kết quả vượt 2.000 ký tự.
- `samePlaceholders(texts: Record<number, string>, placeholder: string, except: number): number[]`: các index mục khác còn chứa đúng chuỗi `placeholder`.

**Quyết định cố định:**

- **Writer, nhánh `fill`:**
  - Prompt `load_prompt("writer", task="fill")`.
  - Dữ liệu gửi: câu được chọn và thông tin dán, trong `tagged("du_lieu", ...)` và `tagged("thong_tin_dan", ...)`.
  - Luồng stream và đề xuất giống action `custom`.
  - Dùng cùng các bộ chặn của ai-edit hiện có.
- **Nội dung `task-fill.md`:** "Viết lại đúng câu được giao: thay chỗ [CẦN BỔ SUNG: …] bằng thông tin trong <thong_tin_dan>, sao cho câu tự nhiên. Chỉ dùng thông tin đã dán; không thêm số, cam kết, tính từ khen hay câu mới. Giữ phần còn lại của câu. Nếu thông tin dán không trả lời đúng chỗ trống, giữ nguyên câu." Trả lời theo cùng định dạng mà action `custom` đang yêu cầu.
- **Web, `fillMissing(index, quote)`:**
  1. Mở ô nhập tại chỗ: textarea, nút "Điền" và "Hủy", tối đa 500 ký tự, đặt giới hạn trong schema Zod theo quy ước dự án.
  2. Khi bấm "Điền":
     - `const next = appendFact(detail.facts, factLine(quote, info))`. Nếu `null` thì báo "Ô thông tin Hupuna đã đầy, hãy rút gọn trong mục Thông tin của Hupuna" và dừng.
     - Nếu `next !== detail.facts` thì `PUT ${base}/facts` với `{ facts: next, competitorRunId: detail.competitorRunId }` (giống `outline-editor.tsx`), rồi `patch({ facts: next })`.
     - Gọi `aiEdit(index, sentenceAround(text, quote), "fill", info)`. Hàm sẵn có trong `draft-editor.tsx` khoảng dòng 415; mở rộng kiểu `EditAction` có `"fill"`.
  3. Sau khi người dùng **Nhận** đề xuất: `const others = samePlaceholders(texts, quote, index)`. Nếu khác rỗng thì hiện thông báo trong trang (không dùng `window.confirm`) "Còn K chỗ giống vậy. Điền luôn?" kèm nút "Điền luôn" và "Thôi". "Điền luôn" chạy `aiEdit` lần lượt cho từng index, mỗi lần chờ người dùng Nhận hoặc Bỏ rồi mới tới chỗ tiếp theo.
- Gỡ `window.prompt` khỏi `fillMissing`.

- [ ] **Step 1: Viết test**

- **writer (`test_edit.py`):**
  - POST `draft/ai-edit` với `{"sectionIndex":0,"selection":"Giá in là [CẦN BỔ SUNG: giá in túi].","action":"fill","instruction":"15.000đ/cái từ 500 cái"}`, FakeLlm stream trả câu mới. Đề xuất chứa câu mới; prompt gửi đi có "<thong_tin_dan>" và nội dung dán.
  - `action:"fill"` thiếu instruction thì 422.
- **web (`fill.test.ts`):**
  - `sentenceAround('A. Giá là [CẦN BỔ SUNG: giá]. B.', '[CẦN BỔ SUNG: giá]') === 'Giá là [CẦN BỔ SUNG: giá].'`
  - Dòng bảng `'| Giá | [CẦN BỔ SUNG: giá] |'` trả nguyên dòng.
  - `factLine('[CẦN BỔ SUNG: giá in túi]', ' 15.000đ ') === '- giá in túi: 15.000đ'`
  - `appendFact('- a: 1', '- a: 1') === '- a: 1'`
  - `appendFact('x'.repeat(1995), '- b: 2') === null`
  - `samePlaceholders({0:'[CẦN BỔ SUNG: giá]', 1:'… [CẦN BỔ SUNG: giá] …', 2:'khác'}, '[CẦN BỔ SUNG: giá]', 0)` bằng `[1]`.
- **web (`draft-section.test.tsx`):** bấm vào chỗ trống thì hiện textarea và nút "Điền", không gọi `window.prompt` (spy `window.prompt` để chắc nó không được gọi).

Chạy, thấy FAIL.

- [ ] **Step 2: Viết code**

- [ ] **Step 3: Chạy lại**

`uv run pytest …` (writer), `npx vitest run` (shared), `npx vitest run src/app/writing && npx tsc --noEmit -p .` (web): tất cả PASS.

---

### Task 8: Kiểm tra cuối

- [ ] **Step 1: Chạy toàn bộ:**
  - API: `cd apps/api && npx jest src/core/rules && npx tsc -p tsconfig.build.json --noEmit`
  - writer: `cd apps/writer && uv run pytest -q -p no:cacheprovider --basetemp="$TEMP/pt-autofix"`
  - shared: `cd packages/shared && npx vitest run`
  - web: `cd apps/web && npx vitest run src/app/writing && npx tsc --noEmit -p .`

  Lỗi có từ trước (không thuộc các file đã đổi) thì ghi lại, không sửa.
- [ ] **Step 2: Thử thật một bài, chỉ khi người dùng đồng ý (tốn lượt gọi AI)**

  - Chạy writer riêng ở cổng 4101 (`.venv/Scripts/python.exe -m uvicorn --factory writer.main:create_app --port 4101`), header `x-internal-key` lấy theo `apps/writer/.env`.
  - Tạo bài "túi giấy đựng quà tết" nhóm 385, generate dàn ý, approve, generate bài.
  - Ghi lại: số W còn lại so với bài 40 (5 W), `autoFixed` của dàn ý và bài, có còn câu "chưa đủ căn cứ" hay câu dẫn link gượng không.
  - Tắt writer 4101 sau khi xong.
- [ ] **Step 3: Báo cáo cho người dùng (tiếng Việt):** file đã đổi, kết quả test, số liệu bài thử, các chỗ dữ liệu đã sửa ở Task 1, và mọi quyết định khác kế hoạch kèm lý do.
